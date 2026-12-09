import { describe, it, expect } from 'vitest';
import {
  initialState,
  readSave,
  advance,
  applyAction,
  available,
  capacities,
  cost,
  type GameState
} from '../src/game/engine';
import {
  initialChapter,
  RESEARCH,
  STRUCTURES,
  ROUTES,
  GOODS,
  goodsCapacity,
  balance,
  type Price,
  type ChapterAction,
  type Good,
  type Research,
  type Structure,
  type Route
} from '../src/game/chapter';
function charter(): GameState {
  const s = initialState();
  s.population = 12;
  Object.assign(s.buildings, { cottage: 4, farm: 3, lumberyard: 3, granary: 1, warehouse: 1, quarry: 2, library: 1 });
  Object.assign(s.workers, { farmer: 2, woodcutter: 4, stoneworker: 2, scholar: 2 });
  s.milestones = ['supplies', 'homestead', 'stone', 'learning', 'charter'];
  s.earned = { food: 120, wood: 200, stone: 140, knowledge: 80 };
  return s;
}
function workshop(): GameState {
  const s = charter();
  s.chapter.research = ['surveying', 'carpentry'];
  s.chapter.built = ['camp', 'workshop'];
  s.chapter.surveyed = ['road'];
  return s;
}
const act = (s: GameState, a: ChapterAction) => applyAction(s, a);
function fill(s: GameState) {
  s.resources = { ...capacities(s) };
  s.earned = { ...s.resources };
}
describe('The River Road economy', () => {
  it('migrates v1 saves without changing any pre-existing progression', () => {
    const { chapter, ...legacy } = charter();
    legacy.schemaVersion = 1;
    legacy.resources.wood = 17;
    const migrated = readSave(JSON.stringify(legacy));
    expect(migrated.chapter).toEqual(initialChapter());
    expect(migrated.schemaVersion).toBe(2);
    expect({ ...migrated, chapter: undefined, schemaVersion: 1 }).toEqual({ ...legacy, chapter: undefined });
    expect(() => readSave(JSON.stringify({ ...legacy, schemaVersion: 99 }))).toThrow();
  });
  it('enforces combined population allocation and returns fixed-order artisans', () => {
    const s = workshop();
    fill(s);
    act(s, { type: 'artisans', count: 2 });
    expect(available(s)).toBe(0);
    expect(() => act(s, { type: 'journey', route: 'river', crew: 1 })).toThrow();
    act(s, { type: 'craft', good: 'planks', mode: 'count', amount: 2 });
    advance(s, 6);
    expect(s.chapter.goods.planks).toBe(2);
    expect(s.chapter.artisans).toBe(0);
    expect(available(s)).toBe(2);
  });
  it('matches long and partitioned crafting across input, capacity, and growth boundaries', () => {
    for (const reserve of [0, 10, 100]) {
      const s = workshop();
      s.workers = { farmer: 0, woodcutter: 0, stoneworker: 0, scholar: 0 };
      s.resources.food = s.earned.food = 25;
      act(s, { type: 'reserves', food: reserve, wood: 0 });
      act(s, { type: 'artisans', count: 3 });
      act(s, { type: 'craft', good: 'provisions', mode: 'stock', amount: 40 });
      s.gathering = 'food';
      const divided = structuredClone(s);
      advance(s, 300);
      for (let i = 0; i < 1200; i++) advance(divided, 0.25);
      expect(s.chapter.goods).toEqual(divided.chapter.goods);
      expect(s.resources.food).toBeCloseTo(divided.resources.food, 7);
      expect(s.population).toBeCloseTo(divided.population, 7);
      expect(s.chapter.partial.provisions).toBeCloseTo(divided.chapter.partial.provisions, 7);
      expect(s.resources.food).toBeGreaterThanOrEqual(0);
    }
  });
  it('partitions simultaneous crafting and journeys with fractional shared work bonuses', () => {
    const s = workshop();
    fill(s);
    s.workers.woodcutter = 2;
    s.chapter.surveyed = [];
    s.chapter.research = ['surveying'];
    s.chapter.goods.provisions = 6;
    s.chapter.bonuses = { craft: 0.05, crew: 0.05 };
    act(s, { type: 'artisans', count: 2 });
    act(s, { type: 'journey', route: 'road', crew: 2 });
    act(s, { type: 'craft', good: 'provisions', mode: 'stock', amount: 40 });
    s.gathering = 'food';
    const split = structuredClone(s);
    advance(s, 100);
    for (let i = 0; i < 1000; i++) advance(split, 0.1);
    expect(s.chapter.goods).toEqual(split.chapter.goods);
    expect(s.chapter.surveyed).toEqual(['road']);
    expect(s.chapter.journey).toBeNull();
    expect(s.resources.food).toBeCloseTo(split.resources.food, 6);
    expect(s.chapter.partial.provisions).toBeCloseTo(split.chapter.partial.provisions, 6);
    expect(available(s)).toBe(2);
  });
  it('retains recipe work through switches and safely pauses at full goods storage', () => {
    const s = workshop();
    fill(s);
    act(s, { type: 'artisans', count: 1 });
    act(s, { type: 'craft', good: 'planks', mode: 'stock', amount: 60 });
    advance(s, 3);
    expect(s.chapter.partial.planks).toBe(3);
    act(s, { type: 'craft', good: 'provisions', mode: 'count', amount: 1 });
    advance(s, 4);
    expect(s.chapter.goods.provisions).toBe(1);
    act(s, { type: 'artisans', count: 1 });
    act(s, { type: 'craft', good: 'planks', mode: 'stock', amount: 60 });
    advance(s, 3);
    expect(s.chapter.goods.planks).toBe(1);
    s.chapter.goods.planks = 60;
    advance(s, 100);
    expect(s.chapter.goods.planks).toBe(60);
    expect(s.chapter.partial.planks).toBe(0);
  });
  it('pauses a paid journey, resumes with another crew size, and returns crew once', () => {
    const s = workshop();
    s.chapter.surveyed = [];
    s.chapter.research = ['surveying'];
    s.chapter.goods.provisions = 10;
    act(s, { type: 'journey', route: 'road', crew: 2 });
    advance(s, 30);
    act(s, { type: 'pause-journey' });
    advance(s, 1000);
    expect(s.chapter.journey?.work).toBe(60);
    expect(s.chapter.goods.provisions).toBe(4);
    expect(available(s)).toBe(2);
    act(s, { type: 'journey', route: 'road', crew: 1 });
    advance(s, 120);
    expect(s.chapter.journey).toBeNull();
    expect(s.chapter.surveyed).toEqual(['road']);
    expect(available(s)).toBe(2);
    expect(() => act(s, { type: 'journey', route: 'road', crew: 1 })).toThrow();
  });
  it('keeps delivery rewards until a full, retry-safe claim can fit', () => {
    const s = workshop();
    s.chapter.research = ['surveying', 'carpentry', 'packing', 'waterworks', 'logistics'];
    s.chapter.built = ['camp', 'workshop', 'crossing', 'mill', 'waystation'];
    s.chapter.surveyed = ['road', 'river', 'mill-survey'];
    s.chapter.goods.provisions = 10;
    act(s, { type: 'journey', route: 'supply', crew: 2 });
    advance(s, 120);
    expect(s.chapter.receipt?.reward).toEqual({ wood: 120, stone: 100 });
    expect(available(s)).toBe(2);
    fill(s);
    expect(() => act(s, { type: 'claim-delivery' })).toThrow();
    expect(s.chapter.receipt).not.toBeNull();
    s.resources.wood = 0;
    s.resources.stone = 0;
    act(s, { type: 'claim-delivery' });
    expect(s.resources.wood).toBe(120);
    expect(() => act(s, { type: 'claim-delivery' })).toThrow();
  });
  it('rejects corrupted allocations, goods and prerequisite flags', () => {
    const s = workshop();
    s.chapter.artisans = 3;
    expect(() => readSave(JSON.stringify(s))).toThrow();
    s.chapter.artisans = 0;
    s.chapter.goods.planks = 61;
    expect(() => readSave(JSON.stringify(s))).toThrow();
    s.chapter.goods.planks = 0;
    s.chapter.research.push('logistics');
    expect(() => readSave(JSON.stringify(s))).toThrow();
  });
  it('keeps the storage ladder reachable through all 500 supported counts', () => {
    const s = charter();
    for (let n = 0; n < 500; n++) {
      s.buildings.granary = s.buildings.warehouse = n;
      for (const id of ['granary', 'warehouse'] as const) {
        const price = cost(s, id);
        expect(price.wood).toBeLessThanOrEqual(capacities(s).wood);
        expect(price.food).toBeLessThanOrEqual(capacities(s).food);
      }
    }
    s.buildings.warehouse = 12;
    expect(cost(s, 'warehouse').wood).toBe(917);
  });
  it('reaches the waystation legally with 12 settlers, empty stores, and zero shared bonuses', () => {
    const s = charter();
    let elapsed = 0;
    const step = (dt: number) => {
      advance(s, dt);
      elapsed += dt;
      if (elapsed > 3600) throw new Error('Chapter stalled');
      expect(available(s)).toBeGreaterThanOrEqual(0);
    };
    const wait = (price: Price) => {
      for (const [r, n] of Object.entries(price)) {
        const cap =
          r === 'planks' || r === 'provisions' ? goodsCapacity(s, r) : capacities(s)[r as keyof typeof s.resources];
        expect(n).toBeLessThanOrEqual(cap);
      }
      while (Object.entries(price).some(([r, n]) => balance(s, r as keyof Price) + 1e-9 < n)) {
        const missing = Object.entries(price).filter(
          ([r, n]) => r !== 'planks' && r !== 'provisions' && s.resources[r as keyof typeof s.resources] + 1e-9 < n
        );
        if (!missing.length) throw new Error('Missing crafted goods');
        s.gathering = missing.sort(
          (a, b) => b[1] - balance(s, b[0] as keyof Price) - (a[1] - balance(s, a[0] as keyof Price))
        )[0][0] as typeof s.gathering;
        step(0.25);
      }
    };
    const research = (id: Research) => {
      wait(RESEARCH[id].cost);
      act(s, { type: 'research', id });
    };
    const establish = (id: Structure) => {
      wait(STRUCTURES[id].cost);
      act(s, { type: 'establish', id });
    };
    const craft = (good: Good, amount: number) => {
      act(s, { type: 'craft', good, mode: 'count', amount });
      act(s, { type: 'artisans', count: 1 });
      s.gathering = good === 'planks' ? 'wood' : 'food';
      while (s.chapter.order) step(0.25);
    };
    const survey = (route: Route) => {
      const d = ROUTES[route];
      if ('provisions' in d) craft('provisions', d.provisions);
      act(s, { type: 'journey', route, crew: 2 });
      s.gathering = 'knowledge';
      while (s.chapter.journey) step(0.25);
    };
    research('surveying');
    establish('camp');
    establish('workshop');
    survey('road');
    research('carpentry');
    craft('planks', 30);
    craft('provisions', 8);
    establish('crossing');
    survey('river');
    research('packing');
    survey('mill-survey');
    research('waterworks');
    wait(cost(s, 'warehouse'));
    applyAction(s, { type: 'buy', building: 'warehouse', quantity: 1 });
    craft('planks', 80);
    craft('provisions', 20);
    establish('mill');
    research('logistics');
    wait(cost(s, 'warehouse'));
    applyAction(s, { type: 'buy', building: 'warehouse', quantity: 1 });
    craft('planks', 100);
    craft('provisions', 30);
    establish('waystation');
    expect(s.chapter.built).toContain('waystation');
    expect(elapsed).toBeLessThan(3600);
    expect(readSave(JSON.stringify(s))).toEqual(s);
  });
});
