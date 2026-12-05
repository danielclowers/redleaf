import { expect, test, type Page } from '@playwright/test';

async function enter(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Enter local settlement' }).click();
  await expect(page.locator('[data-key="gather-food"]')).toBeVisible();
}
async function gatherTo(page: Page, resource: string, target: number) {
  for (let i = 0; i < 100; i++) {
    const amount = Number((await page.locator(`[data-amount="${resource}"]`).innerText()).replaceAll(',', ''));
    if (amount >= target) return;
    await page.locator(`[data-key="gather-${resource}"]`).click();
    await page.waitForTimeout(240);
  }
  throw new Error(`Could not gather ${target} ${resource}`);
}

test('landing, keyboard field notes, both themes, and narrow layout', async ({ page }, testInfo) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: /Every settlement/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in with GitHub' })).toBeVisible();
  await page.getByRole('button', { name: 'Field notes', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('button', { name: 'Switch color theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Switch color theme' }).click();
  await page.screenshot({ path: testInfo.outputPath('landing-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('landing-mobile.png'), fullPage: true });
});

test('play the opening, save through refresh, and fence a second browser session', async ({ page, context }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await enter(page);
  let dropped = false;
  await page.route('**/api/sync', async route => {
    if (!dropped) { dropped = true; await route.fetch(); await route.abort('failed'); }
    else await route.continue();
  });
  await page.locator('[data-key="gather-food"]').click();
  await expect(page.locator('#connection')).toContainText('Reconnecting');
  await expect(page.locator('#connection')).toHaveText('Saved to the server');
  await expect(page.locator('[data-amount="food"]')).toHaveText('2');
  await page.unroute('**/api/sync');
  await gatherTo(page, 'food', 10); await gatherTo(page, 'wood', 16);
  await expect(page.locator('[data-key="buy-farm"]')).toBeVisible();
  await page.locator('[data-key="buy-farm"]').click();
  await expect(page.getByRole('heading', { name: 'Workforce', exact: true })).toBeVisible();
  await page.locator('[data-key="assign-farmer"]').click();
  await expect(page.locator('[data-rate="food"]')).not.toHaveText('+0/s');
  await page.getByRole('button', { name: '10', exact: true }).click();
  await expect(page.locator('[data-key="buy-cottage"]')).toBeDisabled();
  await page.getByRole('button', { name: '1', exact: true }).click();
  await gatherTo(page, 'wood', 20); await gatherTo(page, 'food', 10);
  await page.locator('[data-key="buy-lumberyard"]').click();
  await page.locator('[data-key="assign-woodcutter"]').click();
  await expect(page.locator('[data-rate="wood"]')).not.toHaveText('+0/s');
  await gatherTo(page, 'wood', 12); await gatherTo(page, 'food', 8);
  await page.locator('[data-key="buy-cottage"]').click();
  await expect(page.locator('[data-key="buy-granary"]')).toBeVisible();
  await expect(page.locator('#connection')).toHaveText('Saved to the server');
  await expect(page.locator('[data-key="buy-library"]')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('settlement-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: 'Switch color theme' }).click();
  await page.screenshot({ path: testInfo.outputPath('settlement-light.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.locator('.structure-details summary').first().click();
  await expect(page.locator('.structure-details').first()).toHaveAttribute('open', '');
  await expect(page.locator('.structure-details').first()).toContainText('+2 population capacity');
  await page.locator('.structure-details summary').first().click();
  await page.screenshot({ path: testInfo.outputPath('settlement-mobile.png'), fullPage: true });
  const stored = await page.evaluate(() => Object.keys(localStorage));
  expect(stored.every(key => ['redleaf:theme', 'redleaf:quantity'].includes(key))).toBe(true);
  const tabId = await page.evaluate(() => sessionStorage.getItem('redleaf:tab-session'));
  await page.reload();
  await expect(page.locator('[data-key="buy-granary"]')).toBeVisible();
  await expect(page.locator('#connection')).toHaveText('Saved to the server');
  await expect(page.getByRole('button', { name: 'Play here instead' })).not.toBeVisible();
  await expect(page.locator('[data-rate="food"]')).not.toHaveText('+0/s');
  expect(await page.evaluate(() => sessionStorage.getItem('redleaf:tab-session'))).toBe(tabId);

  // Browsers blocking cross-site cookies can recover through the top-level popup.
  await page.route('**/auth/resume', route => route.fulfill({ json: { token: null } }));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Resume settlement' })).toBeEnabled();
  await page.getByRole('button', { name: 'Resume settlement' }).click();
  await expect(page.locator('[data-key="buy-granary"]')).toBeVisible();
  await expect(page.locator('#connection')).toHaveText('Saved to the server');
  await expect(page.getByRole('button', { name: 'Play here instead' })).not.toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('redleaf:tab-session'))).toBe(tabId);
  await page.unroute('**/auth/resume');

  // window.open inherits sessionStorage; it must still be a separate gameplay tab.
  const duplicatePromise = context.waitForEvent('page');
  await page.evaluate(() => { window.open(location.href, '_blank'); });
  const duplicate = await duplicatePromise;
  await expect(duplicate.getByRole('button', { name: 'Play here instead' })).toBeVisible();
  expect(await duplicate.evaluate(() => sessionStorage.getItem('redleaf:tab-session'))).not.toBe(tabId);
  await expect(duplicate.locator('#notice')).toBeHidden();
  await duplicate.close();
  await expect(page.locator('[data-key="gather-food"]')).toBeEnabled();
  const other = await context.newPage();
  await enter(other);
  await expect(other.getByRole('button', { name: 'Play here instead' })).toBeVisible();
  await other.getByRole('button', { name: 'Play here instead' }).click();
  await expect(other.locator('#connection')).toHaveText('Saved to the server');
  await expect(page.locator('#connection')).toHaveText('Open in another session', { timeout: 20000 });
  await other.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(other.getByRole('heading', { name: /Every settlement/ })).toBeVisible();
  await other.close();
  expect(errors).toEqual([]);
});
