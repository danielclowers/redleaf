# Balancing

Balance lives in `src/game/content.ts`; production and purchase calculations live in `src/game/engine.ts`.

Opening targets: first farm in under a minute, first autonomous production and housing decisions within five minutes, then storage, stone, and knowledge. Manual gathering gives 2 units per action, with a server limit of 5 actions/second and a burst of 10. It supplements automation without replacing worker investment.

All building costs are rounded up per individual purchase before being summed. Bulk purchase controls buy exactly the selected amount if affordable; Max buys the largest affordable amount within the documented building limit. No refunds or resale in this version. Worker controls cap allocation/release to the available number.

Production is linear in assigned workers and multiplied by the matching production building. Population grows continuously but only whole settlers can work. Storage clamps production, and cumulative gathering records count actual gains rather than discarded overflow.

## Initial values

| Resource | Base storage | Base production per worker | Matching workshop |
| --- | ---: | ---: | --- |
| Food | 100 | 0.65/s | Farm |
| Wood | 100 | 0.5/s | Lumberyard |
| Stone | 80 | 0.35/s | Quarry |
| Knowledge | 100 | 0.25/s | Library |

Worker rate is `base × (1 + 0.35 × matching workshop count)`. A workshop is required to assign that profession. Each granary adds 150 food storage. Each warehouse adds 150 wood and 120 stone storage. Each library adds 60 knowledge storage.

| Building | First cost | Cost multiplier | Effect |
| --- | --- | ---: | --- |
| Cottage | 12 wood, 8 food | 1.28 | +2 housing |
| Farm | 15 wood, 5 food | 1.24 | Farmer access and rate |
| Lumberyard | 20 wood, 10 food | 1.24 | Woodcutter access and rate |
| Granary | 30 wood, 15 food | 1.4 | Food storage |
| Warehouse | 35 wood, 20 food | 1.4 | Wood/stone storage |
| Quarry | 50 wood, 30 food | 1.3 | Stoneworker access and rate |
| Library | 70 wood, 45 stone | 1.35 | Scholar access, study, and knowledge storage |

The nth purchase (zero-based owned count) costs `ceil(base × multiplier^n)` per resource. Each building has a defensive 500-count limit. At that limit, the interface disables further purchases.

Population starts at 2 with housing for 4. It grows by 0.09 settlers/s while stored food is at least 10, up to housing capacity. Only whole settlers can work. There is no food upkeep or hidden consumption. Time crossing the food threshold is calculated analytically, so one long update and many short updates give equivalent growth.

## Unlocks and charter

| Milestone | Requirement | Content |
| --- | --- | --- |
| Supplies | Earn 10 food and 10 wood | Farms and lumberyards |
| Homestead | Build 1 cottage | Granary and warehouse |
| Stone | 6 settlers and 80 wood earned | Stone gathering and quarry |
| Learning | 8 settlers and 1 quarry | Library |
| Knowledge | Build 1 library | Study, scholars, and the charter objective |

The charter needs 12 settlers, 3 farms, 3 lumberyards, 2 quarries, and 1 library, then consumes 120 food, 200 wood, 140 stone, and 80 knowledge. It requires at least one granary and warehouse by storage capacity, making storage expansion part of the core arc. Four cottages provide the required 12 housing. Completing the charter does not reset resources, workers, or buildings.

Earned totals record only resources that entered storage. Unlocks remain earned after spending. Manual gathering always remains available for unlocked resources, preventing allocation and food-gate deadlocks. Unknown/locked content stays hidden.

## Validation and tuning notes

Automated reachability follows a legal path from the initial state to the charter, using manual gathering within a 5 actions/s pacing budget, worker production, actual costs, and storage limits. The reference path takes 336 simulated seconds (about 5.6 minutes), and the regression checks require a first unlock within a minute and completion within 20 simulated minutes. This establishes reachability, not a human enjoyment guarantee.

The first Chromium playthrough reached a farm, lumberyard, two assigned workers, and the first cottage in approximately 10 seconds of active game time using quick automated input and the initial gathering burst. A new human player will spend longer reading and choosing. Worker production, bulk-purchase rejection, storage unlocks, refresh recovery, and session takeover were exercised in the actual interface. Further team playtesting should tune whether the initial burst and growth rate feel too generous and how the scholar stage compares with the gathering stage.
