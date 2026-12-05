import { expect, test, type Page } from '@playwright/test';

async function enter(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Enter local settlement' }).click();
  await expect(page.locator('[data-key="gather-food"]')).toBeVisible();
}
async function gatherTo(page: Page, resource: string, target: number) {
  const amount = () => page.locator(`[data-amount="${resource}"]`).innerText().then(text => Number(text.replaceAll(',', '')));
  if (await amount() >= target) return;
  const task = page.locator(`[data-key="gather-${resource}"]`);
  if (await task.getAttribute('aria-pressed') !== 'true') await task.click();
  await expect.poll(amount, { timeout: 45000 }).toBeGreaterThanOrEqual(target);
  if (await task.getAttribute('aria-pressed') === 'true') await task.click();
}

test('landing, keyboard field notes, both themes, and narrow layout', async ({ page }, testInfo) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: /small beginning/ })).toBeVisible();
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
  await page.screenshot({ path: testInfo.outputPath('landing-desktop.png'), fullPage: true, animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('landing-mobile.png'), fullPage: true, animations: 'disabled' });
});

test('play the opening, save through refresh, and fence a second browser session', async ({ page, context }, testInfo) => {
  test.setTimeout(150000);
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
  await expect(page.locator('[data-key="gather-food"]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => Number(await page.locator('[data-amount="food"]').innerText())).toBeGreaterThan(2);
  await page.locator('[data-key="gather-food"]').click();
  await expect(page.locator('[data-key="gather-food"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#connection')).toHaveText('Saved to the server');
  const stoppedFood = await page.locator('[data-amount="food"]').innerText();
  await page.waitForTimeout(1000);
  await expect(page.locator('[data-amount="food"]')).toHaveText(stoppedFood);
  await page.unroute('**/api/sync');
  await gatherTo(page, 'food', 10); await gatherTo(page, 'wood', 16);
  await expect(page.locator('[data-key="buy-farm"]')).toBeVisible();
  await page.locator('[data-key="buy-farm"]').click();
  await expect(page.getByRole('heading', { name: 'Workforce', exact: true })).toBeVisible();
  await page.locator('[data-key="assign-farmer"]').click();
  await expect(page.locator('[data-rate="food"]')).not.toHaveText('+0/s');
  await page.locator('[data-key="gather-wood"]').click();
  await page.screenshot({ path: testInfo.outputPath('opening-desktop.png'), fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Discoveries', exact: true }).click();
  await expect(page.locator('.chronicle .discovery')).toHaveCount(1);
  await page.getByRole('button', { name: 'Story', exact: true }).click();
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
  await page.screenshot({ path: testInfo.outputPath('settlement-desktop.png'), fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Switch color theme' }).click();
  await page.screenshot({ path: testInfo.outputPath('settlement-light.png'), fullPage: true, animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.locator('.structure-details summary').first().click();
  await expect(page.locator('.structure-details').first()).toHaveAttribute('open', '');
  await expect(page.locator('.structure-details').first()).toContainText('+2 population capacity');
  await page.locator('.structure-details summary').first().click();
  await page.screenshot({ path: testInfo.outputPath('settlement-mobile.png'), fullPage: true, animations: 'disabled' });
  const stored = await page.evaluate(() => Object.keys(localStorage));
  expect(stored.every(key => ['redleaf:theme', 'redleaf:quantity'].includes(key))).toBe(true);
  const tabId = await page.evaluate(() => sessionStorage.getItem('redleaf:tab-session'));
  await page.locator('[data-key="gather-wood"]').click();
  await expect(page.locator('[data-key="gather-wood"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#connection')).toHaveText('Saved to the server');
  await page.reload();
  await expect(page.locator('[data-key="buy-granary"]')).toBeVisible();
  await expect(page.locator('#connection')).toHaveText('Saved to the server');
  await expect(page.getByRole('button', { name: 'Play here instead' })).not.toBeVisible();
  await expect(page.locator('[data-rate="food"]')).not.toHaveText('+0/s');
  expect(await page.evaluate(() => sessionStorage.getItem('redleaf:tab-session'))).toBe(tabId);
  await expect(page.locator('[data-key="gather-wood"]')).toHaveAttribute('aria-pressed', 'true');

  // Browsers blocking cross-site cookies can recover through the top-level popup.
  await page.route('**/auth/resume', route => route.fulfill({ json: { token: null } }));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Resume settlement' })).toBeEnabled();
  await page.getByRole('button', { name: 'Resume settlement' }).click();
  await expect(page.locator('[data-key="buy-granary"]')).toBeVisible();
  await expect(page.locator('#connection')).toHaveText('Saved to the server');
  await expect(page.getByRole('button', { name: 'Play here instead' })).not.toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('redleaf:tab-session'))).toBe(tabId);
  await expect(page.locator('[data-key="gather-wood"]')).toHaveAttribute('aria-pressed', 'true');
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
  await expect(other.getByRole('heading', { name: /small beginning/ })).toBeVisible();
  await other.close();
  expect(errors).toEqual([]);
});
