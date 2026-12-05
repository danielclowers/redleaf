export const RESOURCE_IDS = ['food', 'wood', 'stone', 'knowledge'] as const;
export type Resource = typeof RESOURCE_IDS[number];
export const BUILDING_IDS = ['cottage', 'farm', 'lumberyard', 'granary', 'warehouse', 'quarry', 'library'] as const;
export type Building = typeof BUILDING_IDS[number];
export const JOB_IDS = ['farmer', 'woodcutter', 'stoneworker', 'scholar'] as const;
export type Job = typeof JOB_IDS[number];
export type Amounts = Record<Resource, number>;
export type Milestone = 'supplies' | 'homestead' | 'stone' | 'learning' | 'charter';
export type Quantity = 1 | 10 | 25 | 'max';

export const RULES = {
  schemaVersion: 1, heartbeatMs: 8000, graceMs: 20000,
  gatherAmount: 2, clicksPerSecond: 5, clickBurst: 10, batchLimit: 40,
  personalRate: 2,
  populationPerSecond: 0.09, growthFoodGate: 10, buildingLimit: 500,
} as const;

export const RESOURCES: Record<Resource, { name: string; verb: string; working: string; description: string; color: string }> = {
  food: { name: 'Food', verb: 'Forage', working: 'Foraging', description: 'Provisions for new settlers and construction.', color: '#9ed88a' },
  wood: { name: 'Wood', verb: 'Chop', working: 'Chopping', description: 'Timber for shelter, workshops, and storage.', color: '#e5b67b' },
  stone: { name: 'Stone', verb: 'Gather', working: 'Gathering', description: 'Masonry for a lasting settlement.', color: '#94c5de' },
  knowledge: { name: 'Knowledge', verb: 'Study', working: 'Studying', description: 'Ideas recorded by the scholars of Redleaf.', color: '#bca6ee' },
};

export const BUILDINGS: Record<Building, {
  name: string; category: 'Housing' | 'Production' | 'Storage'; description: string;
  base: Partial<Amounts>; scaling: number; milestone?: Milestone;
}> = {
  cottage: { name: 'Cottage', category: 'Housing', description: '+2 population capacity. New settlers arrive when at least 10 food is stored.', base: { wood: 12, food: 8 }, scaling: 1.28 },
  farm: { name: 'Farm', category: 'Production', description: 'Unlocks farmers. Each farm adds +35% to farmer production.', base: { wood: 15, food: 5 }, scaling: 1.24, milestone: 'supplies' },
  lumberyard: { name: 'Lumberyard', category: 'Production', description: 'Unlocks woodcutters. Each lumberyard adds +35% to woodcutter production.', base: { wood: 20, food: 10 }, scaling: 1.24, milestone: 'supplies' },
  granary: { name: 'Granary', category: 'Storage', description: '+150 food storage.', base: { wood: 30, food: 15 }, scaling: 1.4, milestone: 'homestead' },
  warehouse: { name: 'Warehouse', category: 'Storage', description: '+150 wood and +120 stone storage.', base: { wood: 35, food: 20 }, scaling: 1.4, milestone: 'homestead' },
  quarry: { name: 'Quarry', category: 'Production', description: 'Unlocks stoneworkers. Each quarry adds +35% to stoneworker production.', base: { wood: 50, food: 30 }, scaling: 1.3, milestone: 'stone' },
  library: { name: 'Library', category: 'Production', description: 'Unlocks scholars and study. +60 knowledge storage; +35% scholar production per library.', base: { wood: 70, stone: 45 }, scaling: 1.35, milestone: 'learning' },
};

export const JOBS: Record<Job, { name: string; resource: Resource; building: Building; baseRate: number }> = {
  farmer: { name: 'Farmer', resource: 'food', building: 'farm', baseRate: 0.65 },
  woodcutter: { name: 'Woodcutter', resource: 'wood', building: 'lumberyard', baseRate: 0.5 },
  stoneworker: { name: 'Stoneworker', resource: 'stone', building: 'quarry', baseRate: 0.35 },
  scholar: { name: 'Scholar', resource: 'knowledge', building: 'library', baseRate: 0.25 },
};

export const CHARTER = {
  name: 'Settlement charter',
  description: 'Commit Redleaf’s founding principles to the public record. A small settlement, ready for a larger story.',
  cost: { food: 120, wood: 200, stone: 140, knowledge: 80 } satisfies Amounts,
  population: 12,
  buildings: { farm: 3, lumberyard: 3, quarry: 2, library: 1 } as Partial<Record<Building, number>>,
};

export const MILESTONES: { id: Milestone; name: string; text: string }[] = [
  { id: 'supplies', name: 'A promising clearing', text: 'Workshops are available. Build a farm or lumberyard, then assign settlers.' },
  { id: 'homestead', name: 'Room to put down roots', text: 'Your first cottage is standing. Granaries and warehouses are now available.' },
  { id: 'stone', name: 'Foundations in stone', text: 'Six settlers call Redleaf home. Stone gathering and quarries are available.' },
  { id: 'learning', name: 'A place for ideas', text: 'Your settlement can support a library. Every good idea deserves a clear record.' },
  { id: 'charter', name: 'Redleaf, established', text: 'The settlement charter is signed. Your first chapter is complete; the settlement remains yours to grow.' },
];
