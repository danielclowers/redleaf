import type { GameState } from './engine';
import type { Resource } from './content';

export const GOODS = ['planks', 'provisions'] as const;
export type Good = (typeof GOODS)[number];
export type Supply = Resource | Good;
export type Price = Partial<Record<Supply, number>>;
export const SUPPLIES = ['food', 'wood', 'stone', 'knowledge', ...GOODS] as const;
export const supplyName = (id: Supply) => id[0].toUpperCase() + id.slice(1);
export const RESEARCH = {
  surveying: { name: 'Surveying', needs: 'charter', cost: { knowledge: 40 } },
  carpentry: { name: 'Carpentry', needs: 'road', cost: { knowledge: 60 } },
  packing: { name: 'Packing', needs: 'river', cost: { wood: 120, stone: 60, knowledge: 80 } },
  waterworks: { name: 'Waterworks', needs: 'mill-survey', cost: { knowledge: 120 } },
  logistics: { name: 'Logistics', needs: 'mill', cost: { knowledge: 140 } }
} satisfies Record<string, { name: string; needs: string; cost: Price }>;
export type Research = keyof typeof RESEARCH;
export const STRUCTURES = {
  camp: {
    name: 'Survey camp',
    needs: 'surveying',
    cost: { wood: 80, stone: 40 },
    benefit: 'Prepare peaceful expeditions beyond your clearing.'
  },
  workshop: {
    name: 'Workshop',
    needs: 'surveying',
    cost: { wood: 90, stone: 40, knowledge: 20 },
    benefit: 'Assign artisans to prepare provisions and process planks.'
  },
  crossing: {
    name: 'River crossing',
    needs: 'carpentry',
    cost: { wood: 160, stone: 100, knowledge: 40, planks: 30, provisions: 8 },
    benefit: 'Open the way to the riverbank.'
  },
  mill: {
    name: 'Watermill',
    needs: 'waterworks',
    cost: { wood: 400, stone: 300, knowledge: 120, planks: 80, provisions: 20 },
    benefit: 'Planks now need 6 wood and 4 artisan-seconds: 50% faster processing.'
  },
  waystation: {
    name: 'Waystation',
    needs: 'logistics',
    cost: { wood: 500, stone: 400, knowledge: 160, planks: 100, provisions: 30 },
    benefit: 'Complete The River Road and open repeatable local deliveries.'
  }
} satisfies Record<string, { name: string; needs: string; cost: Price; benefit: string }>;
export type Structure = keyof typeof STRUCTURES;
export const ROUTES = {
  road: {
    name: 'Old Road',
    needs: 'camp',
    provisions: 6,
    work: 180,
    description: 'Follow the old track and find a place to cross the river.'
  },
  river: {
    name: 'Riverbank',
    needs: 'crossing',
    provisions: 10,
    work: 360,
    description: 'Survey the banks and locate the abandoned watermill.'
  },
  'mill-survey': {
    name: 'Abandoned Mill',
    needs: 'river',
    provisions: 16,
    work: 600,
    description: 'Record the machinery and learn how to restore it.'
  },
  carpenter: {
    name: 'Carpenter’s delivery',
    needs: 'waystation',
    work: 240,
    cost: { planks: 12 },
    reward: { stone: 80, knowledge: 45 },
    description: 'Exchange spare planks for masonry and recorded knowledge.'
  },
  supply: {
    name: 'Supply route',
    needs: 'waystation',
    work: 240,
    cost: { provisions: 10 },
    reward: { wood: 120, stone: 100 },
    description: 'Bring prepared provisions to our neighbors.'
  }
} satisfies Record<
  string,
  { name: string; needs: string; work: number; description: string; provisions?: number; cost?: Price; reward?: Price }
>;
export type Route = keyof typeof ROUTES;
export type ChapterAction =
  | { type: 'research'; id: Research }
  | { type: 'establish'; id: Structure }
  | { type: 'craft'; good: Good; mode: 'count' | 'stock'; amount: number }
  | { type: 'stop-craft' }
  | { type: 'artisans'; count: number }
  | { type: 'reserves'; food: number; wood: number }
  | { type: 'journey'; route: Route; crew: number }
  | { type: 'pause-journey' }
  | { type: 'cancel-journey' }
  | { type: 'claim-delivery' };
export interface ChapterState {
  research: Research[];
  built: Structure[];
  surveyed: Route[];
  deliveries: Route[];
  goods: Record<Good, number>;
  partial: Record<Good, number>;
  artisans: number;
  order: { good: Good; mode: 'count' | 'stock'; amount: number } | null;
  reserves: { food: number; wood: number };
  journey: { route: Route; crew: number; work: number } | null;
  receipt: { route: Route; reward: Price } | null;
  bonuses: { craft: number; crew: number };
}
export const initialChapter = (): ChapterState => ({
  research: [],
  built: [],
  surveyed: [],
  deliveries: [],
  goods: { planks: 0, provisions: 0 },
  partial: { planks: 0, provisions: 0 },
  artisans: 0,
  order: null,
  reserves: { food: 10, wood: 0 },
  journey: null,
  receipt: null,
  bonuses: { craft: 0, crew: 0 }
});
export const chapterHas = (s: GameState, key: string) =>
  key === 'charter'
    ? s.milestones.includes('charter')
    : [...s.chapter.research, ...s.chapter.built, ...s.chapter.surveyed].includes(key as never);
export const goodsCapacity = (s: GameState, id: Good) =>
  (id === 'planks' ? 60 : 40) * (chapterHas(s, 'packing') ? 2 : 1);
export const balance = (s: GameState, r: Supply) =>
  r === 'planks' || r === 'provisions' ? s.chapter.goods[r] : s.resources[r];
export const extraEmployed = (s: GameState) => (s.chapter?.artisans ?? 0) + (s.chapter?.journey?.crew ?? 0);
export function recipe(s: GameState, good: Good) {
  const mill = chapterHas(s, 'mill');
  return good === 'provisions'
    ? { resource: 'food' as const, input: 6, work: 4 }
    : { resource: 'wood' as const, input: mill ? 6 : 8, work: mill ? 4 : 6 };
}
export function chapterSpend(s: GameState, price: Price): void {
  for (const r of SUPPLIES) if (balance(s, r) + 1e-9 < (price[r] ?? 0)) throw new Error(`Not enough ${r}.`);
  for (const r of SUPPLIES) {
    const n = price[r] ?? 0;
    if (r === 'planks' || r === 'provisions') s.chapter.goods[r] = Math.max(0, s.chapter.goods[r] - n);
    else s.resources[r] = Math.max(0, s.resources[r] - n);
  }
}
const integer = (n: unknown, min: number, max: number): n is number =>
  Number.isSafeInteger(n) && Number(n) >= min && Number(n) <= max;
function requireRule(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
export function chapterAction(
  s: GameState,
  action: ChapterAction,
  available: number,
  caps: Record<Resource, number>
): void {
  const c = s.chapter;
  requireRule(chapterHas(s, 'charter'), 'Sign the settlement charter first.');
  switch (action.type) {
    case 'research': {
      const def = RESEARCH[action.id];
      requireRule(
        def && chapterHas(s, def.needs) && !c.research.includes(action.id),
        'This research is unavailable or already complete.'
      );
      chapterSpend(s, def.cost);
      c.research.push(action.id);
      break;
    }
    case 'establish': {
      const def = STRUCTURES[action.id];
      requireRule(
        def && chapterHas(s, def.needs) && !c.built.includes(action.id),
        'This place is unavailable or already established.'
      );
      chapterSpend(s, def.cost);
      c.built.push(action.id);
      break;
    }
    case 'artisans':
      requireRule(
        chapterHas(s, 'workshop') && integer(action.count, 0, 4) && action.count <= available + c.artisans,
        'Choose up to four available settlers.'
      );
      c.artisans = action.count;
      break;
    case 'craft':
      requireRule(
        GOODS.includes(action.good) &&
          chapterHas(s, 'workshop') &&
          (action.good !== 'planks' || chapterHas(s, 'carpentry')) &&
          ['count', 'stock'].includes(action.mode) &&
          integer(action.amount, 1, goodsCapacity(s, action.good)),
        'Choose an available recipe and an amount within goods storage.'
      );
      c.order = { good: action.good, mode: action.mode, amount: action.amount };
      break;
    case 'stop-craft':
      c.order = null;
      c.artisans = 0;
      break;
    case 'reserves':
      requireRule(
        integer(action.food, 0, 1000000) && integer(action.wood, 0, 1000000),
        'Choose whole reserve amounts from 0 to 1,000,000.'
      );
      c.reserves = { food: action.food, wood: action.wood };
      break;
    case 'journey': {
      const def = ROUTES[action.route];
      requireRule(
        def && chapterHas(s, def.needs) && integer(action.crew, 1, 4),
        'Choose an available route and one to four crew.'
      );
      requireRule(
        action.crew <= available + (c.journey?.crew ?? 0),
        'Release workers or artisans to make room for your crew.'
      );
      if (c.journey) {
        requireRule(c.journey.route === action.route, 'Pause or finish your current journey first.');
        c.journey.crew = action.crew;
        break;
      }
      const delivery = 'reward' in def;
      requireRule(
        delivery ? !c.receipt : !c.surveyed.includes(action.route),
        delivery ? 'Collect the pending delivery first.' : 'This survey is already complete.'
      );
      chapterSpend(s, 'provisions' in def ? { provisions: def.provisions } : def.cost);
      c.journey = { route: action.route, crew: action.crew, work: 0 };
      break;
    }
    case 'pause-journey':
      requireRule(c.journey, 'No journey to pause.');
      c.journey.crew = 0;
      break;
    case 'cancel-journey':
      requireRule(c.journey, 'No journey to cancel.');
      c.journey = null;
      break;
    case 'claim-delivery': {
      requireRule(c.receipt, 'No delivery is waiting.');
      for (const r of ['food', 'wood', 'stone', 'knowledge'] as const)
        requireRule(
          s.resources[r] + (c.receipt.reward[r] ?? 0) <= caps[r] + 1e-9,
          `Make room for the delivery’s ${r} first.`
        );
      for (const r of ['food', 'wood', 'stone', 'knowledge'] as const) {
        const n = c.receipt.reward[r] ?? 0;
        s.resources[r] += n;
        s.earned[r] += n;
      }
      c.receipt = null;
      break;
    }
    default:
      throw new Error('Unknown action.');
  }
}

/** Integrate at exact work/input/output boundaries; the caller supplies raw production. */
export function advanceChapter(
  s: GameState,
  seconds: number,
  raw: (seconds: number) => void,
  rates: Record<Resource, number>,
  caps: Record<Resource, number>
): void {
  const c = s.chapter;
  let remaining = seconds;
  while (remaining > 1e-10) {
    let craftTime = Infinity,
      craftSpeed = 0,
      wait = Infinity;
    const order = c.order,
      good = order?.good,
      rec = good ? recipe(s, good) : null;
    if (
      order &&
      good &&
      rec &&
      c.artisans > 0 &&
      c.goods[good] < goodsCapacity(s, good) &&
      (order.mode === 'count' || c.goods[good] < order.amount)
    ) {
      const threshold = rec.input + c.reserves[rec.resource];
      if (s.resources[rec.resource] + 1e-9 >= threshold) {
        craftSpeed = c.artisans * (1 + c.bonuses.craft);
        craftTime = Math.max(0, (rec.work - c.partial[good]) / craftSpeed);
      } else if (rates[rec.resource] > 0 && caps[rec.resource] + 1e-9 >= threshold)
        wait = (threshold - s.resources[rec.resource]) / rates[rec.resource];
    }
    const journey = c.journey,
      def = journey ? ROUTES[journey.route] : null;
    const crewSpeed = (journey?.crew ?? 0) * (1 + c.bonuses.crew);
    const journeyTime = journey && def && crewSpeed > 0 ? Math.max(0, (def.work - journey.work) / crewSpeed) : Infinity;
    const dt = Math.min(remaining, craftTime, journeyTime, wait);
    raw(dt);
    remaining = Math.max(0, remaining - dt);
    if (good && craftSpeed) c.partial[good] += dt * craftSpeed;
    if (journey) journey.work += dt * crewSpeed;
    if (order && good && rec && craftTime <= dt + 1e-9) {
      s.resources[rec.resource] = Math.max(0, s.resources[rec.resource] - rec.input);
      c.goods[good]++;
      c.partial[good] = 0;
      if (order.mode === 'count' && --order.amount === 0) {
        c.order = null;
        c.artisans = 0;
      }
    }
    if (journey && def && journeyTime <= dt + 1e-9) {
      if ('reward' in def) {
        c.receipt = { route: journey.route, reward: { ...def.reward } };
        if (!c.deliveries.includes(journey.route)) c.deliveries.push(journey.route);
      } else if (!c.surveyed.includes(journey.route)) c.surveyed.push(journey.route);
      c.journey = null;
    }
    // A wait event may land a few ulps below its threshold.
    if (wait <= dt + 1e-9 && rec)
      s.resources[rec.resource] = Math.min(
        caps[rec.resource],
        Math.max(s.resources[rec.resource], rec.input + c.reserves[rec.resource])
      );
  }
}
export function validateChapter(s: GameState): void {
  const c = s.chapter;
  requireRule(c && typeof c === 'object', 'Invalid frontier data.');
  for (const [list, allowed] of [
    [c.research, Object.keys(RESEARCH)],
    [c.built, Object.keys(STRUCTURES)],
    [c.surveyed, ['road', 'river', 'mill-survey']],
    [c.deliveries, ['carpenter', 'supply']]
  ] as const)
    requireRule(
      Array.isArray(list) &&
        new Set(list).size === list.length &&
        list.every((x) => (allowed as readonly string[]).includes(x)),
      'Invalid frontier discoveries.'
    );
  requireRule(integer(c.artisans, 0, 4), 'Invalid artisans.');
  for (const g of GOODS) {
    requireRule(
      Number.isSafeInteger(c.goods?.[g]) && c.goods[g] >= 0 && c.goods[g] <= goodsCapacity(s, g),
      'Invalid goods.'
    );
    requireRule(Number.isFinite(c.partial?.[g]) && c.partial[g] >= 0 && c.partial[g] <= 6, 'Invalid processing work.');
  }
  requireRule(integer(c.reserves?.food, 0, 1000000) && integer(c.reserves?.wood, 0, 1000000), 'Invalid reserves.');
  requireRule([0, 0.05].includes(c.bonuses?.craft) && [0, 0.05].includes(c.bonuses?.crew), 'Invalid work bonuses.');
  if (c.order)
    requireRule(
      GOODS.includes(c.order.good) &&
        ['count', 'stock'].includes(c.order.mode) &&
        integer(c.order.amount, 1, goodsCapacity(s, c.order.good)) &&
        chapterHas(s, 'workshop') &&
        (c.order.good !== 'planks' || chapterHas(s, 'carpentry')),
      'Invalid workshop order.'
    );
  if (c.journey) {
    const d = ROUTES[c.journey.route];
    requireRule(
      d &&
        chapterHas(s, d.needs) &&
        integer(c.journey.crew, 0, 4) &&
        Number.isFinite(c.journey.work) &&
        c.journey.work >= 0 &&
        c.journey.work < d.work,
      'Invalid journey.'
    );
  }
  if (c.receipt) {
    const d = ROUTES[c.receipt.route];
    requireRule(
      d &&
        'reward' in d &&
        chapterHas(s, 'waystation') &&
        c.deliveries.includes(c.receipt.route) &&
        JSON.stringify(c.receipt.reward) === JSON.stringify(d.reward),
      'Invalid delivery.'
    );
  }
  for (const id of c.research) requireRule(chapterHas(s, RESEARCH[id].needs), 'Invalid research prerequisites.');
  for (const id of c.built) requireRule(chapterHas(s, STRUCTURES[id].needs), 'Invalid building prerequisites.');
  for (const id of c.surveyed) requireRule(chapterHas(s, ROUTES[id].needs), 'Invalid survey prerequisites.');
  if (c.artisans) requireRule(chapterHas(s, 'workshop'), 'Artisans need a workshop.');
  if (c.goods.planks || c.goods.provisions || c.built.length || c.research.length || c.journey || c.receipt)
    requireRule(chapterHas(s, 'charter'), 'Frontier needs a charter.');
}
export function chapterObjective(s: GameState): { title: string; detail: string; progress: number } {
  for (const [key, title, detail] of [
    ['surveying', 'Chart a path beyond the clearing', 'Research Surveying to begin The River Road.'],
    ['camp', 'Establish a survey camp', 'Build your survey camp and workshop below.'],
    ['workshop', 'Prepare for the journey', 'Build a workshop, assign artisans, and prepare provisions.'],
    ['road', 'Follow the Old Road', 'Prepare 6 provisions and send available settlers to survey the road.'],
    ['carpentry', 'Learn carpentry', 'Research Carpentry to begin processing planks.'],
    ['crossing', 'Restore your crossing', 'Prepare 30 planks and 8 provisions, then restore the river crossing.'],
    ['river', 'Explore the riverbank', 'Send a peaceful survey along the river.'],
    ['packing', 'Make room for crafted goods', 'Research Packing to store 120 planks and 80 provisions.'],
    ['mill-survey', 'Inspect the abandoned mill', 'Survey its machinery to discover Waterworks.'],
    ['waterworks', 'Understand the waterwheel', 'Research Waterworks to restore the mill.'],
    ['mill', 'Bring the watermill back to life', 'Store 400 wood and 300 stone; prepare 80 planks and 20 provisions.'],
    ['logistics', 'Connect with our neighbors', 'Research Logistics for a waystation.'],
    ['waystation', 'Establish your waystation', 'Store 500 wood and 400 stone; prepare 100 planks and 30 provisions.']
  ])
    if (!chapterHas(s, key)) {
      const research = RESEARCH[key as Research],
        structure = STRUCTURES[key as Structure],
        route = ROUTES[key as Route];
      const price: Price | undefined = research?.cost ?? structure?.cost;
      const values = price ? SUPPLIES.filter((r) => price[r]).map((r) => Math.min(1, balance(s, r) / price[r]!)) : [];
      const progress = route
        ? s.chapter.journey?.route === key
          ? s.chapter.journey.work / route.work
          : 0
        : values.length
          ? values.reduce((a, b) => a + b, 0) / values.length
          : 0;
      return { title, detail, progress };
    }
  return {
    title: 'The River Road, reopened',
    detail: 'Your waystation is ready. Run local deliveries, improve your settlement, and build with the fellowship.',
    progress: 1
  };
}
