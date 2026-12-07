import { describe, expect, it } from 'vitest';
import { BUILDINGS, BUILDING_IDS, CHARTER, JOBS, JOB_IDS, RESOURCE_IDS, RULES, type Building } from '../src/game/content';
import { advance, applyAction, available, buildingUnlocked, canAfford, capacities, charterRequirements, cost, employed, hasMilestone, housing, initialState, maxAffordable, perWorker, rates, readSave, resourceUnlocked, updateMilestones, type GameState } from '../src/game/engine';

const buy = (s: GameState, building: Building) => applyAction(s, { type: 'buy', building, quantity: 1 });
function stocked(): GameState {
  const s = initialState();
  s.milestones = ['supplies', 'homestead', 'stone', 'learning'];
  s.buildings.warehouse = 8; s.buildings.granary = 8;
  for (const id of RESOURCE_IDS) s.resources[id] = s.earned[id] = capacities(s)[id];
  return s;
}

describe('economy', () => {
  it('applies fellowship rewards to workers while keeping personal work at two per second', () => {
    const s = initialState(); s.buildings.farm = 2; s.workers.farmer = 1;
    applyAction(s, { type: 'work', resource: 'food' });
    const expected = 2 + .65 * 1.7 * 1.15;
    expect(rates(s, .15).food).toBeCloseTo(expected);
    const split = structuredClone(s);
    advance(s, 10, .15);
    for (let i = 0; i < 40; i++) advance(split, .25, .15);
    expect(s.resources.food).toBeCloseTo(expected * 10);
    expect(split.resources.food).toBeCloseTo(s.resources.food);
    expect(split.population).toBeCloseTo(s.population);
  });

  it('starts, switches, and stops a personal task without repeated clicking', () => {
    const s = initialState();
    for (let i = 0; i < 20; i++) applyAction(s, { type: 'work', resource: 'food' });
    expect(s.resources.food).toBe(0);
    advance(s, 5); expect(s.resources.food).toBe(10);
    applyAction(s, { type: 'work', resource: 'wood' });
    advance(s, 3);
    expect(s.resources.food).toBe(10); expect(s.resources.wood).toBe(6);
    applyAction(s, { type: 'work', resource: null });
    advance(s, 10); expect(s.resources.wood).toBe(6);
  });

  it('keeps workers producing independently when the personal task stops or switches', () => {
    const s = initialState(); s.buildings.farm = 1; s.workers.farmer = 1;
    applyAction(s, { type: 'work', resource: 'food' }); advance(s, 10);
    expect(s.resources.food).toBeCloseTo((2 + 0.65 * 1.35) * 10);
    applyAction(s, { type: 'work', resource: 'wood' }); advance(s, 10);
    expect(s.resources.food).toBeCloseTo(20 + 0.65 * 1.35 * 20);
    applyAction(s, { type: 'work', resource: null }); advance(s, 10);
    expect(s.resources.food).toBeCloseTo(20 + 0.65 * 1.35 * 30);
    expect(s.resources.wood).toBe(20);
  });

  it('rejects locked or malformed tasks and lets a selected task resume after storage is spent', () => {
    const s = initialState();
    expect(() => applyAction(s, { type: 'work', resource: 'stone' })).toThrow();
    expect(() => applyAction(s, { type: 'work', resource: 'fake' } as never)).toThrow();
    expect(() => applyAction(s, { type: 'work' } as never)).toThrow();
    applyAction(s, { type: 'work', resource: 'wood' }); advance(s, 100);
    expect(s.resources.wood).toBe(100); expect(s.earned.wood).toBe(100);
    s.resources.wood -= 12; advance(s, 2); expect(s.resources.wood).toBe(92);
  });

  it('splits personal food production at the growth threshold consistently', () => {
    const once = initialState(); applyAction(once, { type: 'work', resource: 'food' });
    const split = structuredClone(once);
    advance(once, 12); for (let i = 0; i < 48; i++) advance(split, 0.25);
    expect(once.resources.food).toBeCloseTo(split.resources.food, 8);
    expect(once.population).toBeCloseTo(split.population, 8);
  });
  it('starts with only food, wood, two settlers, and a cottage purchase', () => {
    const s = initialState();
    expect(s.population).toBe(2); expect(housing(s)).toBe(4);
    expect(BUILDING_IDS.filter(id => buildingUnlocked(s, id))).toEqual(['cottage']);
    expect(RESOURCE_IDS.filter(id => resourceUnlocked(s, id))).toEqual(['food', 'wood']);
  });

  it('gathers actual gains and does not count discarded overflow', () => {
    const s = initialState();
    s.resources.wood = s.earned.wood = 99;
    applyAction(s, { type: 'gather', resource: 'wood', count: 5 });
    expect(s.resources.wood).toBe(100); expect(s.earned.wood).toBe(100);
  });

  it('produces the expected fractional amount and respects caps', () => {
    const s = initialState(); s.buildings.farm = 2; s.workers.farmer = 2;
    advance(s, 10);
    expect(s.resources.food).toBeCloseTo(2 * 0.65 * 1.7 * 10);
    advance(s, 1000); expect(s.resources.food).toBe(100);
  });

  it('a new production building benefits all existing workers', () => {
    const s = stocked(); s.workers.woodcutter = 2; s.buildings.lumberyard = 1;
    const before = rates(s).wood;
    buy(s, 'lumberyard');
    expect(rates(s).wood).toBeGreaterThan(before);
    expect(perWorker(s, 'woodcutter')).toBeCloseTo(JOBS.woodcutter.baseRate * 1.7);
  });

  it('is invariant under time partitioning, including crossing the food growth threshold', () => {
    const once = initialState(); once.buildings.farm = 1; once.workers.farmer = 1;
    const split = structuredClone(once);
    advance(once, 30);
    for (let i = 0; i < 120; i++) advance(split, 0.25);
    expect(once.population).toBeCloseTo(split.population, 8);
    expect(once.resources.food).toBeCloseTo(split.resources.food, 8);
  });

  it('rejects negative or nonfinite elapsed time', () => {
    for (const value of [-1, NaN, Infinity]) expect(() => advance(initialState(), value)).toThrow();
  });
});

describe('purchases and storage', () => {
  it('rounds each cost before summing and charges exactly the displayed bulk price', () => {
    const s = stocked();
    const expected = Array.from({ length: 10 }, (_, i) => Math.ceil(BUILDINGS.cottage.base.wood! * BUILDINGS.cottage.scaling ** i - 1e-10)).reduce((a, b) => a + b, 0);
    expect(cost(s, 'cottage', 10).wood).toBe(expected);
    const before = s.resources.wood;
    applyAction(s, { type: 'buy', building: 'cottage', quantity: 10 });
    expect(s.resources.wood).toBe(before - expected); expect(s.buildings.cottage).toBe(10);
  });

  it('rejects unaffordable bulk purchases without buying a partial quantity', () => {
    const s = initialState(); s.resources.food = s.earned.food = 100; s.resources.wood = s.earned.wood = 100;
    const before = structuredClone(s);
    expect(() => applyAction(s, { type: 'buy', building: 'cottage', quantity: 10 })).toThrow();
    expect(s).toEqual(before);
  });

  it('Max finds the exact affordable boundary for each building', () => {
    for (const id of BUILDING_IDS) {
      const s = stocked();
      const n = maxAffordable(s, id);
      expect(canAfford(s, cost(s, id, n))).toBe(true);
      expect(canAfford(s, cost(s, id, n + 1))).toBe(false);
      applyAction(s, { type: 'buy', building: id, quantity: 'max' });
      expect(s.buildings[id]).toBe((id === 'warehouse' || id === 'granary' ? 8 : 0) + n);
    }
  });

  it('storage expansions raise the relevant caps and never create resources', () => {
    const s = stocked(); const before = capacities(s);
    buy(s, 'warehouse');
    expect(capacities(s).wood).toBe(before.wood + 150);
    expect(capacities(s).stone).toBe(before.stone + 120);
    const food = capacities(s).food; buy(s, 'granary'); expect(capacities(s).food).toBe(food + 150);
  });

  it('cannot purchase locked or nonexistent buildings or unsupported quantities', () => {
    expect(() => buy(initialState(), 'library')).toThrow();
    expect(() => applyAction(initialState(), { type: 'buy', building: 'fake', quantity: 1 } as never)).toThrow();
    expect(() => applyAction(stocked(), { type: 'buy', building: 'cottage', quantity: -1 } as never)).toThrow();
  });
});

describe('population and workers', () => {
  it('requires stored food, stops at housing, and resumes after expansion', () => {
    const s = initialState(); advance(s, 100); expect(s.population).toBe(2);
    s.resources.food = s.earned.food = 10; advance(s, 100); expect(s.population).toBe(4);
    s.resources.wood = s.earned.wood = 20; s.resources.food = s.earned.food = 30;
    buy(s, 'cottage'); advance(s, 100); expect(s.population).toBe(6);
  });

  it('allows only whole available settlers and caps bulk assignments and releases', () => {
    const s = initialState(); s.population = 2.9; s.buildings.farm = 1;
    applyAction(s, { type: 'assign', job: 'farmer', direction: 1, quantity: 25 });
    expect(s.workers.farmer).toBe(2); expect(available(s)).toBe(0);
    expect(() => applyAction(s, { type: 'assign', job: 'farmer', direction: 1, quantity: 1 })).toThrow();
    applyAction(s, { type: 'assign', job: 'farmer', direction: -1, quantity: 'max' });
    expect(s.workers.farmer).toBe(0); expect(available(s)).toBe(2);
  });

  it('requires a workshop and permits free reassignment', () => {
    const s = initialState();
    expect(() => applyAction(s, { type: 'assign', job: 'farmer', direction: 1, quantity: 1 })).toThrow();
    s.buildings.farm = s.buildings.lumberyard = 1;
    applyAction(s, { type: 'assign', job: 'farmer', direction: 1, quantity: 1 });
    applyAction(s, { type: 'assign', job: 'farmer', direction: -1, quantity: 1 });
    applyAction(s, { type: 'assign', job: 'woodcutter', direction: 1, quantity: 1 });
    expect(employed(s)).toBe(1);
  });
});

describe('progression and save boundaries', () => {
  it('keeps earned unlocks after resources are spent', () => {
    const s = initialState();
    for (const resource of ['food', 'wood'] as const) applyAction(s, { type: 'gather', resource, count: 5 });
    expect(hasMilestone(s, 'supplies')).toBe(true);
    s.resources.food = s.resources.wood = 0; updateMilestones(s);
    expect(hasMilestone(s, 'supplies')).toBe(true);
  });

  it('round-trips current saves and rejects corrupt/future versions', () => {
    const s = initialState(); expect(readSave(JSON.stringify(s))).toEqual(s);
    expect(() => readSave(JSON.stringify({ ...s, schemaVersion: 999 }))).toThrow(/migration/);
    expect(() => readSave(JSON.stringify({ ...s, population: -1 }))).toThrow();
    s.workers.farmer = 99; expect(() => readSave(JSON.stringify(s))).toThrow();
  });

  it('loads original saves with no personal task and preserves every existing value', () => {
    const s = stocked();
    const legacy = { ...s } as Partial<GameState>; delete legacy.gathering;
    expect(readSave(JSON.stringify(legacy))).toEqual(s);
    expect(() => readSave(JSON.stringify({ ...s, gathering: 'fake' }))).toThrow();
    expect(() => readSave(JSON.stringify({ ...initialState(), gathering: 'stone' }))).toThrow();
  });

  it('the entire charter is reachable from the initial state without changing balances directly', () => {
    const s = initialState();
    let elapsed = 0;
    const gather = (resource: 'food' | 'wood' | 'stone' | 'knowledge', target: number) => {
      if (target > capacities(s)[resource]) throw new Error(`Storage trap: ${resource} ${target}`);
      applyAction(s, { type: 'work', resource });
      let safety = 0;
      while (s.resources[resource] < target && safety++ < 2400) {
        advance(s, 0.5); elapsed += 0.5;
      }
      expect(s.resources[resource]).toBeGreaterThanOrEqual(target);
    };
    const build = (id: Building) => { const price = cost(s, id); for (const resource of RESOURCE_IDS) if (price[resource]) gather(resource, price[resource]!); buy(s, id); };
    gather('food', 10); gather('wood', 10);
    expect(elapsed).toBeLessThan(60);
    build('farm'); expect(elapsed).toBeLessThan(30); build('lumberyard');
    applyAction(s, { type: 'assign', job: 'farmer', direction: 1, quantity: 1 });
    applyAction(s, { type: 'assign', job: 'woodcutter', direction: 1, quantity: 1 });
    build('cottage'); build('warehouse'); build('granary');
    gather('food', 15); gather('wood', 80); advance(s, 60); elapsed += 60;
    expect(hasMilestone(s, 'stone')).toBe(true);
    build('quarry'); build('cottage'); gather('food', 15); advance(s, 60); elapsed += 60;
    expect(hasMilestone(s, 'learning')).toBe(true);
    build('library'); build('cottage'); build('cottage');
    build('farm'); build('farm'); build('lumberyard'); build('lumberyard'); build('quarry');
    for (const resource of RESOURCE_IDS) gather(resource, CHARTER.cost[resource]);
    advance(s, 120); elapsed += 120;
    expect(charterRequirements(s)).toEqual([]);
    applyAction(s, { type: 'charter' });
    expect(hasMilestone(s, 'charter')).toBe(true);
    expect(readSave(JSON.stringify(s))).toEqual(s);
    expect(elapsed).toBeLessThan(1200);
    console.info(`Reference start/stop charter path: ${Math.ceil(elapsed)} simulated seconds.`);
  });
});
