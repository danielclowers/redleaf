import { initialChapter, extraEmployed, advanceChapter, chapterAction, chapterObjective, validateChapter, type ChapterState, type ChapterAction } from './chapter';
import { BUILDINGS, BUILDING_IDS, CHARTER, JOBS, JOB_IDS, RESOURCE_IDS, RULES, type Amounts, type Building, type Job, type Milestone, type Quantity, type Resource } from './content';

export interface GameState {
  schemaVersion: number;
  chapter: ChapterState;
  resources: Amounts;
  earned: Amounts;
  buildings: Record<Building, number>;
  workers: Record<Job, number>;
  population: number;
  milestones: Milestone[];
  activeSeconds: number;
  gathering: Resource | null;
}

export type Action = ChapterAction
  | { type: 'work'; resource: Resource | null }
  | { type: 'gather'; resource: Resource; count: number }
  | { type: 'buy'; building: Building; quantity: Quantity }
  | { type: 'assign'; job: Job; quantity: Quantity; direction: 1 | -1 }
  | { type: 'charter' };

export class GameError extends Error {}

export function initialState(): GameState {
  return {
    schemaVersion: RULES.schemaVersion, chapter: initialChapter(),
    resources: { food: 0, wood: 0, stone: 0, knowledge: 0 },
    earned: { food: 0, wood: 0, stone: 0, knowledge: 0 },
    buildings: Object.fromEntries(BUILDING_IDS.map(id => [id, 0])) as Record<Building, number>,
    workers: { farmer: 0, woodcutter: 0, stoneworker: 0, scholar: 0 },
    population: 2, milestones: [], activeSeconds: 0, gathering: null,
  };
}

export const housing = (s: GameState) => 4 + s.buildings.cottage * 2;
export const employed = (s: GameState) => JOB_IDS.reduce((n, id) => n + s.workers[id], 0);
export const available = (s: GameState) => Math.max(0, Math.floor(s.population + 1e-9) - employed(s) - extraEmployed(s));
export const hasMilestone = (s: GameState, id: Milestone) => s.milestones.includes(id);
export const buildingUnlocked = (s: GameState, id: Building) => !BUILDINGS[id].milestone || hasMilestone(s, BUILDINGS[id].milestone!);
export const jobUnlocked = (s: GameState, id: Job) => s.buildings[JOBS[id].building] > 0;
export const resourceUnlocked = (s: GameState, id: Resource) => id === 'food' || id === 'wood' || (id === 'stone' ? hasMilestone(s, 'stone') : s.buildings.library > 0);
export const capacities = (s: GameState): Amounts => ({ food: 100 + s.buildings.granary * 150, wood: 100 + s.buildings.warehouse * 150, stone: 80 + s.buildings.warehouse * 120, knowledge: 100 + s.buildings.library * 60 });
export const perWorker = (s: GameState, id: Job, workerBonus = 0) => JOBS[id].baseRate * (1 + s.buildings[JOBS[id].building] * 0.35) * (1 + workerBonus);
export function rates(s: GameState, workerBonus = 0): Amounts {
  const result: Amounts = { food: 0, wood: 0, stone: 0, knowledge: 0 };
  for (const id of JOB_IDS) result[JOBS[id].resource] += s.workers[id] * perWorker(s, id, workerBonus);
  if (s.gathering) result[s.gathering] += RULES.personalRate;
  return result;
}

function gain(s: GameState, resource: Resource, amount: number): void {
  const actual = Math.max(0, Math.min(capacities(s)[resource] - s.resources[resource], amount));
  s.resources[resource] += actual;
  s.earned[resource] += actual;
}

export function updateMilestones(s: GameState): void {
  const unlock = (id: Milestone, condition: boolean) => { if (condition && !hasMilestone(s, id)) s.milestones.push(id); };
  unlock('supplies', s.earned.food >= 10 && s.earned.wood >= 10);
  unlock('homestead', s.buildings.cottage >= 1);
  unlock('stone', s.population >= 6 && s.earned.wood >= 80);
  unlock('learning', s.population >= 8 && s.buildings.quarry >= 1);
}

/** Mutates the supplied state. Splits analytically at the food threshold, not per tick. */
function advanceRaw(s: GameState, seconds: number, workerBonus = 0): void {
  if (!Number.isFinite(seconds) || seconds < 0) throw new GameError('Invalid elapsed time.');
  const production = rates(s, workerBonus);
  let growingSeconds = seconds;
  if (s.resources.food < RULES.growthFoodGate) {
    growingSeconds = production.food > 0 ? Math.max(0, seconds - (RULES.growthFoodGate - s.resources.food) / production.food) : 0;
  }
  for (const id of RESOURCE_IDS) gain(s, id, production[id] * seconds);
  s.population = Math.min(housing(s), s.population + growingSeconds * RULES.populationPerSecond);
  s.activeSeconds += seconds;
  updateMilestones(s);
}

export function advance(s: GameState, seconds: number, workerBonus = 0): void {
  if (!Number.isFinite(seconds) || seconds < 0) throw new GameError('Invalid elapsed time.');
  s.chapter ??= initialChapter();
  if (!s.chapter.order && !s.chapter.journey) { advanceRaw(s, seconds, workerBonus); return; }
  advanceChapter(s, seconds, dt => advanceRaw(s, dt, workerBonus), rates(s, workerBonus), capacities(s));
}

export function cost(s: GameState, id: Building, count = 1): Partial<Amounts> {
  if (!Number.isInteger(count) || count < 0 || count > RULES.buildingLimit || s.buildings[id] + count > RULES.buildingLimit) throw new GameError('Building limit reached.');
  const def = BUILDINGS[id];
  const result: Partial<Amounts> = {};
  for (const resource of RESOURCE_IDS) {
    const base = def.base[resource];
    if (base === undefined) continue;
    let total = 0;
    for (let i = 0; i < count; i++) {
      const n = s.buildings[id] + i;
      const increments = id === 'warehouse' ? { wood: 100, food: 60 } : id === 'granary' ? { wood: 90, food: 45 } : null;
      total += increments && n > 8 ? Math.ceil(base * def.scaling ** 8 - 1e-10) + (increments[resource as 'wood' | 'food'] ?? 0) * (n - 8) : Math.ceil(base * def.scaling ** n - 1e-10);
    }
    result[resource] = total;
  }
  return result;
}

export const canAfford = (s: GameState, price: Partial<Amounts>) => RESOURCE_IDS.every(id => s.resources[id] + 1e-9 >= (price[id] ?? 0));
export function maxAffordable(s: GameState, id: Building): number {
  let lo = 0;
  let hi = RULES.buildingLimit - s.buildings[id];
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (canAfford(s, cost(s, id, mid))) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
function spend(s: GameState, price: Partial<Amounts>): void {
  if (!canAfford(s, price)) throw new GameError('Not enough resources.');
  for (const id of RESOURCE_IDS) s.resources[id] = Math.max(0, s.resources[id] - (price[id] ?? 0));
}

export function charterRequirements(s: GameState): string[] {
  const missing: string[] = [];
  if (s.population + 1e-9 < CHARTER.population) missing.push(`${CHARTER.population} settlers`);
  for (const [id, amount] of Object.entries(CHARTER.buildings) as [Building, number][]) {
    if (s.buildings[id] < amount) missing.push(`${amount} ${BUILDINGS[id].name.toLowerCase()}${amount > 1 ? 's' : ''}`);
  }
  return missing;
}

export function applyAction(s: GameState, action: Action): void {
  s.chapter ??= initialChapter();
  switch (action.type) {
    case 'work': {
      if (action.resource !== null && (!RESOURCE_IDS.includes(action.resource) || !resourceUnlocked(s, action.resource))) throw new GameError('This resource is not available yet.');
      s.gathering = action.resource;
      break;
    }
    case 'gather': {
      if (!RESOURCE_IDS.includes(action.resource) || !resourceUnlocked(s, action.resource)) throw new GameError('This resource is not available yet.');
      if (!Number.isInteger(action.count) || action.count < 1 || action.count > RULES.clickBurst) throw new GameError('Invalid gathering quantity.');
      gain(s, action.resource, action.count * RULES.gatherAmount);
      break;
    }
    case 'buy': {
      if (!BUILDING_IDS.includes(action.building) || !buildingUnlocked(s, action.building)) throw new GameError('This building is not available yet.');
      validateQuantity(action.quantity);
      const amount = action.quantity === 'max' ? maxAffordable(s, action.building) : action.quantity;
      if (amount < 1) throw new GameError('Not enough resources.');
      spend(s, cost(s, action.building, amount));
      s.buildings[action.building] += amount;
      break;
    }
    case 'assign': {
      if (!JOB_IDS.includes(action.job) || !jobUnlocked(s, action.job)) throw new GameError('Build the matching workshop first.');
      validateQuantity(action.quantity);
      if (action.direction !== 1 && action.direction !== -1) throw new GameError('Invalid worker direction.');
      const limit = action.direction === 1 ? available(s) : s.workers[action.job];
      const amount = action.quantity === 'max' ? limit : Math.min(action.quantity, limit);
      if (amount === 0) throw new GameError(action.direction === 1 ? 'No unassigned settlers.' : 'No workers to release.');
      s.workers[action.job] += amount * action.direction;
      break;
    }
    case 'charter':
      if (hasMilestone(s, 'charter')) throw new GameError('The charter is already signed.');
      if (!hasMilestone(s, 'learning') || charterRequirements(s).length) throw new GameError('The settlement is not ready for its charter.');
      spend(s, CHARTER.cost);
      s.milestones.push('charter');
      break;
    default: chapterAction(s, action, available(s), capacities(s));
  }
  updateMilestones(s);
}

function validateQuantity(value: unknown): void {
  if (![1, 10, 25, 'max'].includes(value as Quantity)) throw new GameError('Choose 1, 10, 25, or Max.');
}

export function objective(s: GameState): { title: string; detail: string; progress: number } {
  if (!hasMilestone(s, 'supplies')) return { title: 'Discover your first workshops', detail: `Gather 10 food and 10 wood. Click a task once to start; click it again to stop.`, progress: (Math.min(10, s.earned.food) + Math.min(10, s.earned.wood)) / 20 };
  if (!s.buildings.farm || !s.buildings.lumberyard) return { title: 'Put the clearing to work', detail: 'Build a farm and a lumberyard. Assign settlers to start automatic production.', progress: (Number(s.buildings.farm > 0) + Number(s.buildings.lumberyard > 0)) / 2 };
  if (!hasMilestone(s, 'homestead')) return { title: 'A place to call home', detail: 'Build your first cottage. Keep 10 food stored to welcome new settlers.', progress: Math.min(1, s.resources.wood / 12) * 0.5 + Math.min(1, s.resources.food / 8) * 0.5 };
  if (!hasMilestone(s, 'stone')) return { title: 'Grow beyond the clearing', detail: 'Welcome 6 settlers and gather 80 wood in total. Expand storage as your supplies grow.', progress: Math.min(1, s.population / 6) * 0.5 + Math.min(1, s.earned.wood / 80) * 0.5 };
  if (!hasMilestone(s, 'learning')) return { title: 'Lay lasting foundations', detail: 'Build a quarry and welcome 8 settlers to discover the next chapter.', progress: Number(s.buildings.quarry > 0) * 0.5 + Math.min(1, s.population / 8) * 0.5 };
  if (!s.buildings.library) return { title: 'Keep a record', detail: 'Build a library. Scholars will turn idle hands into new ideas.', progress: Math.min(1, s.resources.wood / 70) * 0.5 + Math.min(1, s.resources.stone / 45) * 0.5 };
  if (!hasMilestone(s, 'charter')) return { title: 'Write the settlement charter', detail: '12 settlers · 3 farms · 3 lumberyards · 2 quarries · 1 library. Gather the charter supplies below.', progress: (Math.min(1, s.population / 12) + Math.min(1, s.buildings.farm / 3) + Math.min(1, s.buildings.lumberyard / 3) + Math.min(1, s.buildings.quarry / 2) + Math.min(1, s.resources.knowledge / 80)) / 5 };
  return chapterObjective(s);
}

/** Version migration boundary. Invalid/future saves fail closed, never reset. */
export function readSave(raw: string): GameState {
  const s = JSON.parse(raw) as GameState;
  if (!s || ![1, RULES.schemaVersion].includes(s.schemaVersion)) throw new GameError('This save needs a supported migration. Your progress has been preserved.');
  if (s.schemaVersion === 1) { s.chapter = initialChapter(); s.schemaVersion = RULES.schemaVersion; }
  validateChapter(s);
  // Additive extension: original saves had no personal task. Keep every existing balance.
  if (s.gathering === undefined) s.gathering = null;
  const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  if (!s.resources || !s.earned || !s.buildings || !s.workers || !finite(s.population) || !finite(s.activeSeconds) || !Array.isArray(s.milestones)) throw new GameError('Invalid save. Your progress has been preserved.');
  for (const id of RESOURCE_IDS) if (!finite(s.resources[id]) || !finite(s.earned[id])) throw new GameError('Invalid resource data.');
  for (const id of BUILDING_IDS) if (!Number.isInteger(s.buildings[id]) || s.buildings[id] < 0 || s.buildings[id] > RULES.buildingLimit) throw new GameError('Invalid building data.');
  for (const id of JOB_IDS) if (!Number.isInteger(s.workers[id]) || s.workers[id] < 0) throw new GameError('Invalid worker data.');
  if (employed(s) + extraEmployed(s) > Math.floor(s.population + 1e-9) || s.population > housing(s) || s.milestones.some(id => !['supplies', 'homestead', 'stone', 'learning', 'charter'].includes(id))) throw new GameError('Invalid progression data.');
  const caps = capacities(s);
  if (s.gathering !== null && (!RESOURCE_IDS.includes(s.gathering) || !resourceUnlocked(s, s.gathering))) throw new GameError('Invalid gathering task.');
  for (const id of RESOURCE_IDS) if (s.resources[id] > caps[id] + 1e-9 || s.earned[id] + 1e-9 < s.resources[id]) throw new GameError('Invalid resource bounds.');
  return s;
}
