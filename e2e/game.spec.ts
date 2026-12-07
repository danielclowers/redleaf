import { expect, test, type Page } from '@playwright/test';

async function enter(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Enter local settlement' }).click();
  await expect(page.locator('[data-key="gather-food"]')).toBeVisible();
}
async function gatherTo(page: Page, resource: string, target: number) {
  const amount = () => page.locator(`[data-amount="${resource}"]`).innerText().then(text => Number(text.replaceAll(',', '')));
  const task = page.locator(`[data-key="gather-${resource}"]`);
  for (let attempt = 0; attempt < 3; attempt++) {
    await expect(page.locator('#connection')).toHaveText('Saved to the server');
    if (await amount() >= target) return;
    if (await task.getAttribute('aria-pressed') !== 'true') await task.click();
    await expect.poll(amount, { timeout: 45000 }).toBeGreaterThanOrEqual(target);
    if (await task.getAttribute('aria-pressed') === 'true') await task.click();
    // A prediction may cross the target just before the authoritative stop balance.
    await expect(page.locator('#connection')).toHaveText('Saved to the server');
  }
  expect(await amount()).toBeGreaterThanOrEqual(target);
}

async function clickWithoutScroll(page: Page, key: string) {
  const button = page.locator(`[data-key="${key}"]`);
  await button.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const before = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  await button.click();
  await expect(page.locator('#connection')).toHaveText('Saved to the server');
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const after = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
}

test('landing, keyboard field notes, both themes, and narrow layout', async ({ page }, testInfo) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: /small beginning/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in to Redleaf' })).toBeVisible();
  await page.getByRole('button', { name: 'Field notes', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('button', { name: 'Switch color theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: testInfo.outputPath('landing-light-desktop.png'), fullPage: true, animations: 'disabled' });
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
  // A running task should visibly update between the four-per-second control refreshes.
  const counterUpdates = await page.locator('[data-amount="food"]').evaluate(el => new Promise<number>(resolve => {
    const values = new Set([el.textContent]);
    const observer = new MutationObserver(() => values.add(el.textContent));
    observer.observe(el, { childList: true, characterData: true, subtree: true });
    setTimeout(() => { observer.disconnect(); resolve(values.size); }, 700);
  }));
  expect(counterUpdates).toBeGreaterThan(6);
  await expect(page.locator('[data-amount="food"]')).toHaveText(/^\d+\.\d$/);
  await page.locator('[data-key="gather-food"]').click();
  await expect(page.locator('[data-key="gather-food"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#connection')).toHaveText('Saved to the server');
  const stoppedFood = await page.locator('[data-amount="food"]').innerText();
  await page.waitForTimeout(1000);
  await expect(page.locator('[data-amount="food"]')).toHaveText(stoppedFood);
  await page.unroute('**/api/sync');
  await gatherTo(page, 'food', 10); await gatherTo(page, 'wood', 16);
  await expect(page.locator('[data-key="buy-farm"]')).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 600 });
  await clickWithoutScroll(page, 'buy-farm');
  await expect(page.getByRole('heading', { name: 'Workforce', exact: true })).toBeVisible();
  await clickWithoutScroll(page, 'assign-farmer');
  await expect(page.locator('[data-key="assign-farmer"]')).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 1000 });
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

test('two players meet, visit, chat, and contribute safely through a lost reply', async ({ browser }, testInfo) => {
  test.setTimeout(150000);
  const ownerContext = await browser.newContext();
  const friendContext = await browser.newContext();
  const owner = await ownerContext.newPage(), friend = await friendContext.newPage();
  const errors: string[] = [];
  owner.on('pageerror', e => errors.push(e.message)); friend.on('pageerror', e => errors.push(e.message));
  try {
    await enter(owner);
    await expect(owner.locator('#connection')).toHaveText(/Saved to the server|Open in another session/);
    if (await owner.getByRole('button', { name: 'Play here instead' }).isVisible()) await owner.getByRole('button', { name: 'Play here instead' }).click();
    await expect(owner.locator('#connection')).toHaveText('Saved to the server');
    const login = await friendContext.request.post('http://127.0.0.1:8788/auth/development', { headers: { Origin: 'http://127.0.0.1:5174' }, data: { fixture: 'friend' } });
    expect(login.ok()).toBe(true);
    await friend.addInitScript(() => sessionStorage.setItem('redleaf:returning', 'true'));
    await friend.goto('./');
    await expect(friend.locator('[data-key="gather-wood"]')).toBeVisible();
    await gatherTo(friend, 'wood', 12);
    await expect(friend.locator('#connection')).toHaveText('Saved to the server');
    await owner.locator('.fellowship-nav').click();
    await expect(owner.locator('#roster')).toContainText('local-friend');
    await expect(owner.locator('#roster')).toContainText('local-settler');
    await owner.locator('.roster-member').filter({ hasText: 'local-friend' }).click();
    await expect(owner.locator('#visit-content')).toContainText('READ ONLY');
    await expect(owner.locator('#visit-content')).toContainText('local-friend');
    await owner.getByRole('button', { name: 'Close', exact: true }).click();
    await friend.locator('.fellowship-nav').click();
    await expect(friend.locator('#project-overview')).toContainText('Common Workshop');
    await friend.locator('#guild-message').fill('<script>window.badMessage=true</script> Let’s build the workshop!');
    await friend.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(friend.locator('#message-status')).toContainText('Message sent');
    await expect(owner.locator('#guild-messages')).toContainText('Let’s build the workshop!', { timeout: 20000 });
    expect(await owner.evaluate(() => 'badMessage' in window)).toBe(false);
    await owner.locator('#guild-message').fill('A draft survives roster updates.');
    const friendBefore = await friend.locator('#donation-preview').innerText();
    expect(friendBefore).toContain('Contribute up to 10 wood');
    let lost = false, body = '';
    await friend.route('**/api/fellowship/contribute', async route => {
      if (!lost) { lost = true; body = route.request().postData()!; await route.fetch(); await route.abort('failed'); }
      else { expect(route.request().postData()).toBe(body); await route.continue(); }
    });
    await friend.locator('[data-social="contribute"]').click();
    await expect(friend.locator('#connection')).toContainText('Reconnecting');
    await expect(friend.locator('#notice')).toContainText('Contributed 10 wood');
    await expect(friend.locator('#connection')).toHaveText('Saved to the server');
    await expect(owner.locator('#project-overview')).toContainText('10 / 200', { timeout: 20000 });
    await expect(owner.locator('#guild-message')).toHaveValue('A draft survives roster updates.');
    await expect(owner.locator('#guild-events').getByText('local-friend', { exact: true })).toHaveCount(1);
    await friend.reload();
    await expect(friend.locator('#connection')).toHaveText('Saved to the server');
    await friend.locator('.fellowship-nav').click();
    await expect(friend.locator('#project-overview')).toContainText('10 / 200');
    await expect(friend.locator('#guild-messages')).toContainText('Let’s build the workshop!');

    // Another gameplay tab can still browse social features without taking over.
    const observer = await ownerContext.newPage();
    await enter(observer);
    await expect(observer.getByRole('button', { name: 'Play here instead' })).toBeVisible();
    await observer.locator('.fellowship-nav').click();
    await expect(observer.locator('#roster')).toContainText('local-friend');
    await expect(observer.locator('[data-social="contribute"]')).toBeDisabled();
    await observer.close();
    await owner.screenshot({ path: testInfo.outputPath('fellowship-desktop.png'), fullPage: true, animations: 'disabled' });
    await owner.setViewportSize({ width: 390, height: 844 });
    expect(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await owner.screenshot({ path: testInfo.outputPath('fellowship-mobile.png'), fullPage: true, animations: 'disabled' });
    await owner.getByRole('button', { name: 'Switch color theme' }).click();
    await owner.screenshot({ path: testInfo.outputPath('fellowship-light.png'), fullPage: true, animations: 'disabled' });

    // Social errors are local to the fellowship; authoritative saving continues.
    await owner.route('**/api/fellowship', route => route.abort('failed'));
    await owner.getByRole('button', { name: 'Back to settlement' }).click();
    await owner.locator('.fellowship-nav').click();
    await expect(owner.locator('#social-status')).toContainText('Your settlement saves independently');
    await owner.getByRole('button', { name: 'Back to settlement' }).click();
    await owner.waitForResponse(r => r.url().endsWith('/api/sync') && r.status() === 200);
    await expect(owner.locator('#connection')).toHaveText('Saved to the server');
    expect(errors).toEqual([]);
  } finally { await ownerContext.close(); await friendContext.close(); }
});

test('invite code registration, direct sign-in, legacy account conversion, and recovery', async ({ browser }, testInfo) => {
  test.setTimeout(120000);
  const ownerContext = await browser.newContext(), friendContext = await browser.newContext();
  const owner = await ownerContext.newPage(), friend = await friendContext.newPage();
  const errors: string[] = [];
  owner.on('pageerror', error => errors.push(error.message)); friend.on('pageerror', error => errors.push(error.message));
  const password = 'Maple!2026'; // Registration and account setup must accept exactly ten characters.
  try {
    await enter(owner);
    await expect(owner.locator('#connection')).toHaveText(/Saved to the server|Open in another session/);
    if (await owner.getByRole('button', { name: 'Play here instead' }).isVisible()) await owner.getByRole('button', { name: 'Play here instead' }).click();
    await expect(owner.locator('#connection')).toHaveText('Saved to the server');
    await owner.getByRole('button', { name: 'Account', exact: true }).click();
    await expect(owner.locator('#account-intro')).toContainText('existing settlement');
    await owner.locator('#account-name').fill('Keeper Daniel');
    await owner.locator('#new-password').fill(password);
    await owner.locator('#confirm-password').fill(password);
    await owner.getByRole('button', { name: 'Save sign-in details' }).click();
    await expect(owner.locator('#account-status')).toContainText('permissions are preserved');
    await owner.locator('#close-account').click();
    await owner.locator('.fellowship-nav').click();
    await owner.locator('#guild-admin summary').click();
    await owner.getByRole('button', { name: 'Generate invite code', exact: true }).click();
    await expect(owner.locator('#invite-code-output')).toHaveValue(/^RL-/);
    const invite = await owner.locator('#invite-code-output').inputValue();
    await friend.goto('./');
    await friend.getByRole('button', { name: 'Switch color theme' }).click();
    const popupPromise = friend.waitForEvent('popup');
    await friend.getByRole('button', { name: 'Use an invite code', exact: true }).click();
    const popup = await popupPromise;
    popup.on('pageerror', error => errors.push(error.message));
    expect(new URL(popup.url()).hostname).toBe('127.0.0.1');
    await expect(popup.locator('html')).toHaveAttribute('data-theme', 'light');
    await popup.getByRole('button', { name: 'Switch color theme' }).click();
    await expect(popup.locator('html')).toHaveAttribute('data-theme', 'dark');
    await popup.evaluate(() => document.fonts.ready);
    await popup.screenshot({ path: testInfo.outputPath('registration-dark.png'), fullPage: true, animations: 'disabled' });
    await popup.getByRole('button', { name: 'Switch color theme' }).click();
    await popup.screenshot({ path: testInfo.outputPath('registration-light.png'), fullPage: true, animations: 'disabled' });
    await popup.getByLabel('Invite or recovery code', { exact: true }).fill(invite);
    await popup.getByLabel('Player name', { exact: true }).fill('Cedar Friend');
    await popup.getByLabel('Choose a password', { exact: true }).fill(password);
    await popup.getByRole('button', { name: 'Use code & enter Redleaf', exact: true }).click();
    await expect(friend.locator('[data-key="gather-food"]')).toBeVisible();
    await expect(friend.locator('#connection')).toHaveText('Saved to the server');
    await gatherTo(friend, 'food', 5);
    const before = Number(await friend.locator('[data-amount="food"]').innerText());
    await friend.reload();
    await expect(friend.locator('#connection')).toHaveText('Saved to the server');
    expect(Number(await friend.locator('[data-amount="food"]').innerText())).toBeGreaterThanOrEqual(before - .1);
    await friend.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(friend.getByRole('button', { name: 'Sign in to Redleaf', exact: true })).toBeVisible();
    const signInPromise = friend.waitForEvent('popup');
    await friend.getByRole('button', { name: 'Sign in to Redleaf', exact: true }).click();
    const signIn = await signInPromise;
    await signIn.getByLabel('Player name', { exact: true }).fill('Cedar Friend');
    await signIn.getByLabel('Password', { exact: true }).fill(password);
    await signIn.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(friend.locator('[data-key="gather-food"]')).toBeVisible();
    await expect(friend.locator('#connection')).toHaveText('Saved to the server');
    expect(Number(await friend.locator('[data-amount="food"]').innerText())).toBeGreaterThanOrEqual(before - .1);
    await owner.locator('#guild-admin summary').click();
    await owner.locator('#guild-admin summary').click();
    const member = owner.locator('.admin-member').filter({ hasText: 'Cedar Friend' });
    await member.getByRole('button', { name: 'Recovery code', exact: true }).click();
    await expect(owner.locator('#code-status')).toContainText('Recovery code ready');
    const recovery = await owner.locator('#invite-code-output').inputValue();
    expect(recovery).not.toBe(invite);
    await friend.getByRole('button', { name: 'Sign out', exact: true }).click();
    const recoverPromise = friend.waitForEvent('popup');
    await friend.getByRole('button', { name: 'Use an invite code', exact: true }).click();
    const recover = await recoverPromise;
    await recover.getByLabel('Invite or recovery code', { exact: true }).fill(recovery);
    await recover.getByLabel('Player name', { exact: true }).fill('Cedar Returned');
    await recover.getByLabel('Choose a password', { exact: true }).fill('another quiet river password');
    await recover.getByRole('button', { name: 'Use code & enter Redleaf', exact: true }).click();
    await expect(friend.locator('[data-key="gather-food"]')).toBeVisible();
    await expect(friend.locator('#connection')).toHaveText('Saved to the server');
    expect(Number(await friend.locator('[data-amount="food"]').innerText())).toBeGreaterThanOrEqual(before - .1);
    await friend.locator('.fellowship-nav').click();
    await expect(friend.locator('#roster')).toContainText('Cedar Returned');
    await expect(friend.locator('#roster')).toContainText('Keeper Daniel');
    await friend.setViewportSize({ width: 390, height: 844 });
    expect(await friend.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await friend.screenshot({ path: testInfo.outputPath('invite-account-mobile.png'), fullPage: true, animations: 'disabled' });
    expect(errors).toEqual([]);
    expect(await friend.evaluate(() => Object.keys(localStorage).every(key => ['redleaf:theme', 'redleaf:quantity'].includes(key)))).toBe(true);
    // A privileged response arriving after sign-out must not repopulate an invite.
    let release!: () => void, fetched!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { fetched = resolve; });
    await owner.route('**/api/fellowship/codes', async route => {
      const response = await route.fetch(); fetched(); await held;
      await route.fulfill({ response });
    });
    await owner.getByRole('button', { name: 'Generate invite code', exact: true }).click();
    await started;
    await expect(owner.locator('#connection')).toHaveText('Saved to the server');
    await owner.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(owner.getByRole('heading', { name: /small beginning/ })).toBeVisible();
    const lateResponse = owner.waitForResponse(r => r.url().endsWith('/api/fellowship/codes'));
    release(); await (await lateResponse).finished();
    await owner.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(owner.locator('#invite-code-output')).toHaveValue('');
    await expect(owner.locator('#generated-code')).toBeHidden();

  } finally { await ownerContext.close(); await friendContext.close(); }
});
