import { test, expect } from '@playwright/test';
import { initialState, advance, applyAction, capacities, type Action } from '../src/game/engine';
import type { Snapshot } from '../src/game/protocol';

test('chartered settlement crafts, pauses and resumes surveys, and claims a saved delivery', async ({
  page
}, testInfo) => {
  const state = initialState();
  state.population = 12;
  Object.assign(state.buildings, {
    cottage: 4,
    farm: 3,
    lumberyard: 3,
    granary: 2,
    warehouse: 3,
    quarry: 2,
    library: 3
  });
  Object.assign(state.workers, { farmer: 2, woodcutter: 4, stoneworker: 2, scholar: 2 });
  state.milestones = ['supplies', 'homestead', 'stone', 'learning', 'charter'];
  state.resources = { ...capacities(state) };
  state.earned = { ...state.resources };
  let model: Snapshot = {
    state,
    workerBonus: 0,
    revision: 0,
    sequence: 0,
    sessionId: null,
    serverTime: Date.now(),
    activeUntil: 0,
    player: { id: '11111111-1111-4111-8111-111111111111', name: 'River explorer', admin: false }
  };
  let lastAt = Date.now();
  const api = 'http://127.0.0.1:8788';
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => sessionStorage.setItem('redleaf:returning', 'true'));
  await page.route(`${api}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname,
      now = Date.now();
    let data: unknown;
    if (path === '/auth/resume') data = { token: 'a'.repeat(64) };
    else if (path === '/api/state') data = model;
    else if (path === '/api/acquire') {
      const body = route.request().postDataJSON();
      model = {
        ...model,
        sessionId: body.sessionId,
        revision: model.revision + 1,
        serverTime: now,
        activeUntil: now + 20000
      };
      lastAt = now;
      data = model;
    } else if (path === '/api/sync') {
      const body = route.request().postDataJSON();
      advance(model.state, Math.max(0, Math.min(now, model.activeUntil) - lastAt) / 1000);
      for (const action of body.actions as Action[]) applyAction(model.state, action);
      model = {
        ...model,
        revision: model.revision + 1,
        sequence: body.sequence,
        serverTime: now,
        activeUntil: now + 20000
      };
      lastAt = now;
      data = { snapshot: model, messages: [] };
    } else if (path === '/api/fellowship')
      data = {
        serverTime: now,
        workerBonus: 0,
        members: [],
        projects: [],
        messages: [],
        events: [],
        contributions: []
      };
    else if (path.endsWith('/presence')) data = { ok: true };
    else throw new Error(`Unexpected fixture route ${path}`);
    await route.fulfill({
      json: data,
      headers: { 'Access-Control-Allow-Origin': 'http://127.0.0.1:5174', 'Access-Control-Allow-Credentials': 'true' }
    });
  });
  await page.goto('./');
  const saved = () => expect(page.locator('#connection')).toHaveText('Saved to the server');
  const action = (type: string, id?: string) =>
    page.locator(`[data-frontier="${type}"]${id ? `[data-id="${id}"]` : ''}`);
  await action('research', 'surveying').click();
  await action('establish', 'camp').click();
  await action('establish', 'workshop').click();
  await saved();
  await page.locator('#artisan-count').fill('2');
  await action('artisans').click();
  await page.locator('#craft-good').selectOption('provisions');
  await page.locator('#craft-amount').fill('6');
  await action('craft').click();
  await expect(page.locator('[data-good="provisions"]')).toHaveText('6 / 40', { timeout: 20000 });
  await expect(page.locator('#artisan-summary')).toContainText('0 assigned');
  await action('journey', 'road').click();
  await expect
    .poll(() => page.locator('#journey-work').evaluate((el: HTMLProgressElement) => el.value))
    .toBeGreaterThan(0);
  await action('pause-journey').click();
  await saved();
  await expect(page.locator('#journey-status')).toContainText('Paused · crew returned');
  const progress = model.state.chapter.journey!.work;
  await page.reload();
  await expect(page.locator('#journey-status')).toContainText('Paused · crew returned');
  expect(model.state.chapter.journey!.work).toBeCloseTo(progress, 3);
  // Continue from a legitimately near-complete saved survey; no long real-time wait is needed for the UI assertion.
  model.state.chapter.journey!.work = 178;
  await action('journey', 'road').click();
  await expect(action('research', 'carpentry')).toBeVisible();
  await saved();
  // Review a later saved settlement and its pending, already-earned delivery receipt.
  model.state.chapter.research = ['surveying', 'carpentry', 'packing', 'waterworks', 'logistics'];
  model.state.chapter.built = ['camp', 'workshop', 'crossing', 'mill', 'waystation'];
  model.state.chapter.surveyed = ['road', 'river', 'mill-survey'];
  model.state.chapter.journey = null;
  model.state.chapter.receipt = { route: 'supply', reward: { wood: 120, stone: 100 } };
  model.state.chapter.deliveries = ['supply'];
  model.state.resources.wood = 0;
  model.state.resources.stone = 0;
  await page.reload();
  await expect(page.locator('#objective-title')).toHaveText('The River Road, reopened');
  await action('claim-delivery').click();
  await saved();
  await expect(action('claim-delivery')).toHaveCount(0);
  expect(model.state.resources.wood).toBeGreaterThanOrEqual(120);
  await page.locator('#craft-good').selectOption('planks');
  await expect(page.locator('#craft-recipe')).toContainText('6 wood · 4 artisan-seconds');
  await page.setViewportSize({ width: 1024, height: 600 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('river-road-small-monitor.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('river-road-mobile.png'), fullPage: true });
  expect(errors).toEqual([]);
});
