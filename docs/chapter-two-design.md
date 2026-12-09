# Chapter Two: The River Road

Implementation baseline — December 9, 2026. Chapter Two is implemented from this design; release verification is recorded in [deployment.md](deployment.md). The numerical audit below records the original design model separately from automated implementation checks. Human pacing feedback remains necessary.

## Agreed direction

Redleaf is a peaceful settlement game about exploring, learning, and rebuilding. Personal chapters are completable alone. Optional Fellowship projects provide shared accomplishments and useful benefits. Start/stop decisions and sustained work remain the primary interaction.

Production, crafting, expeditions, and deliveries all follow the current connection rules. An authenticated gameplay session advances through server-confirmed connected time, bounded by the existing 20-second grace interval. An expired connection awards no intervening progress on return. No activity uses an independent wall-clock finish time. Offline visits remain read-only saved snapshots.

Population keeps its current food threshold, housing rules, and growth rate. Player levels, combat, starvation, prestige resets, unrestricted gifts, an auction market, and attendance requirements are outside this chapter.

## The personal arc

Signing the charter immediately reveals the next objective: establish a survey camp. Explore the old road, learn carpentry, restore your crossing, survey the river and its abandoned mill, reopen the mill, then establish a waystation. The waystation completes the chapter and opens repeatable local deliveries.

The personal frontier represents your settlement's access and discoveries. Fellowship facilities are separate communal places: another player's completion never silently skips your discoveries or construction. Players can share an accomplishment without being online together.

The draft adds two goods, one production profession, three surveys, five research purchases, and two unique buildings. Restorations are one-time location projects rather than additional endlessly purchasable buildings. A minimum-charter settlement can finish without recruiting more settlers.

## Unlock order and proposed costs

Personal research and restorations are paid in full. Completion flags are permanent: spending supplies afterward never relocks an earned discovery.

| Step | Prerequisite | Cost | Result |
| --- | --- | --- | --- |
| Research Surveying | Charter | 40 knowledge | Survey camp and workshop available. |
| Establish survey camp | Surveying | 80 wood, 40 stone | Frontier, one expedition party, Old Road survey. |
| Build workshop | Surveying | 90 wood, 40 stone, 20 knowledge | Artisans and provisions recipe. |
| Survey Old Road | Camp; available crew | 6 provisions; 180 crew-seconds | Discover your crossing; unlock Carpentry. |
| Research Carpentry | Old Road surveyed | 60 knowledge | Planks recipe and crossing restoration. |
| Restore your crossing | Carpentry | 160 wood, 100 stone, 40 knowledge, 30 planks, 8 provisions | Riverbank survey available. |
| Survey Riverbank | Personal crossing | 10 provisions; 360 crew-seconds | Locate mill; unlock Packing and Mill Survey. |
| Research Packing | Riverbank surveyed | 120 wood, 60 stone, 80 knowledge | Goods capacities become 120 planks and 80 provisions. |
| Survey abandoned mill | Riverbank surveyed | 16 provisions; 600 crew-seconds | Inspect mill; unlock Waterworks. |
| Research Waterworks | Mill surveyed | 120 knowledge | Mill restoration available. |
| Restore your mill | Waterworks | 400 wood, 300 stone, 120 knowledge, 80 planks, 20 provisions | Improve plank recipe; unlock Logistics. |
| Research Logistics | Mill restored | 140 knowledge | Waystation restoration available. |
| Establish your waystation | Logistics | 500 wood, 400 stone, 160 knowledge, 100 planks, 30 provisions | Chapter complete; local deliveries available. |

The camp and workshop are each built once. Crossing, mill, and waystation have location cards. Existing cottages, farms, and other structures keep their purposes. Packing is optional for surveying but required by later construction quantities.

The camp can be built first, but its departure screen explicitly requires provisions. The objective guides the player to build the workshop and prepare six provisions. Initial raw costs fit minimum-charter storage. Later objectives identify necessary storage expansion before the player waits on an impossible price.

## Workshop, goods, and orders

One workshop processes one selected recipe at a time. Assign 1–4 artisans from available whole settlers. Work is proportional to artisan count when inputs and output space are available. Two artisans take half as long as one. The existing quantity control can allocate artisans, capped by available people and the workshop's four-artisan limit.

| Good | Inputs per finished unit | Work per unit | Initial capacity | Uses |
| --- | --- | --- | --- | --- |
| Plank | 8 wood | 6 artisan-seconds | 60 | Restorations, deliveries, shared projects. |
| Provisions | 6 food | 4 artisan-seconds | 40 | Surveys, restorations, deliveries. |

Packing doubles both capacities. The restored personal mill changes planks to 6 wood and 4 artisan-seconds: 25% less wood and 50% greater throughput at the same artisan count. It adds neither another profession nor another material.

Choose a fixed quantity or target stock. A completed fixed-quantity order returns its artisans to the available pool. A target-stock order retains assigned artisans while satisfied so it can resume after goods are spent. Either order pauses when inputs, reserves, or output space prevent progress. Show its pause reason; workers can always be released explicitly.

The editable food reserve defaults to 10 and the wood reserve to zero. Both controls are available immediately. A finished unit may spend inputs only if the resulting balance respects its reserve. Ordinary workers and personal gathering keep running independently.

Each recipe retains less than one unit of partial work when stopped or switched. Inputs are spent atomically when an output completes. Work accrues only while inputs above reserves and output space are available. Spending inputs elsewhere pauses progress without granting unpaid output. Time updates split at completion, reserve, shortage, and capacity boundaries so partitioned and long updates agree.

Show goods compactly within Workshop and project costs rather than adding two large resource cards above the settlement. Personal work continues to select one raw resource at 2/s.

## Expeditions and settlers

One expedition party contains 1–4 whole settlers. Each contributes one crew-second per connected second. With two crew, the surveys take 90 seconds, 3 minutes, and 5 minutes. Supplies are paid once when the journey begins. Essential discoveries are guaranteed at completion, with no random-drop gate.

The common allocation rule is:

`ordinary workers + artisans + reserved expedition crew <= floor(population)`

Departure requires available people and never silently removes existing workers. The panel identifies jobs the player could release. A journey's completion returns crew to the available pool and records its discovery once. Repeated requests cannot duplicate payment, progress, or rewards.

Manual pause returns the crew while retaining journey progress and paid supplies. That journey still occupies the one party slot. Resume reserves any valid crew size without another payment. Cancel is a separate explicit action that discards the journey's partial progress without refunding supplies; explain it before applying it. Offer pause prominently.

Disconnection retains the selected expedition and reserved crew, but progress stops when the granted interval expires. Refresh and valid session takeover resume the authoritative journey. After reconnecting, the player can pause it to free the crew. Settlement visits and social polling never advance another player's trip.

Completed surveys stay complete. A discovered location can wait indefinitely for restoration without decay or failure.

## Waystation deliveries

Two repeatable deliveries use the same party slot. Each takes 240 crew-seconds, or two connected minutes with two crew. Pay inputs at dispatch; pause, reconnect, and crew changes follow expedition rules.

| Delivery | Payment | Return |
| --- | --- | --- |
| Carpenter's delivery | 12 planks | 80 stone and 45 knowledge |
| Supply route | 10 provisions | 120 wood and 100 stone |

These convert spare goods into a different resource mix; they are not promises of better output than every worker allocation. The first completion adds a short Chronicle entry. Later completions avoid discovery-feed spam.

Rewards remain in one pending delivery receipt until collected. Collection is all-or-nothing, checks storage, and is idempotent. Full storage never discards a reward. Crew return immediately. A pending receipt blocks a new delivery but not a survey, crafting, construction, or ordinary production. This bounds the reward inbox to one receipt.

Show the return and current free storage before dispatch, then explain any claim blockage. Each reward fits the minimum waystation-era raw capacities. No daily resets, exclusive calendar rewards, or attendance streaks are involved.

This is a finite authored chapter with a small repeatable economy afterward, not a promise of months of content. Further regions should introduce meaningful destinations before extending costs or timers.

## Optional Fellowship facilities

Preserve the three existing shared projects, their contribution history, and their earned worker bonuses. Add two separate communal projects in parallel once an eligible member reaches the personal crossing. Neither requires the whole roster to reach a milestone or be online.

| Project | Cumulative requirements | Shared reward |
| --- | --- | --- |
| Trail markers | 300 wood, 120 stone, 20 planks | +5% expedition and delivery crew work rate. |
| Common toolshed | 600 wood, 400 stone, 60 planks, 30 provisions | +5% artisan work rate. |

Each reward applies once. Separate bonus caps preserve the existing 15% ordinary-worker bonus. The existing bonus continues to affect the four raw-resource professions; the new work-rate bonuses govern artisans and crews. They change work speed, not recipe yield or personal gathering. New rewards begin with the player's next confirmed interval, with no retroactive work.

All personal research, construction, and chapter completion remain reachable with every shared bonus at zero. Shared completion never finishes a private restoration or reserves/debits another player's settlers or supplies.

Contributions are voluntary and capped by remaining requirements and available supplies. A nonbinding chat note such as “I can bring planks” reserves nothing. Do not introduce automatic worker pledges in this release. Veterans can contribute heavily, but exclusive rewards do not depend on contribution rank or the final deposit. A small contribution receives acknowledgment too. New members inherit communal facilities and bonuses.

Keep existing project history visible and show facilities in a small Fellowship commons panel. Personal delivery goals and chat remain available after the facilities are complete; additional shared commissions are a later content option, not an unspecified dependency of this chapter. Unrestricted gifts and an auction market are deferred.

Read-only visits include saved discoveries, restoration status, artisans, and expedition progress, with an as-of timestamp. Label rates and timers as saved setup/progress when the owner is offline. Private balances, credentials, and session identifiers remain excluded.

## Storage foundation

With 12 current warehouses, wood capacity is 1,900 and warehouse 13 costs 1,985 wood. More production cannot resolve that price above capacity.

Preferred correction: retain existing granary/warehouse prices through zero-based owned count 8, then switch to a linear tail. Keep per-purchase rounding and bulk summation. Preserve owned buildings and previously spent supplies without refunds.

For owned count `n` and original resource base `b`:

```text
n <= 8: ceil(b * 1.4^n)
n > 8:  ceil(b * 1.4^8) + increment * (n - 8)
```

| Building | Subsequent wood increment | Subsequent food increment |
| --- | ---: | ---: |
| Warehouse | 100 | 60 |
| Granary | 90 | 45 |

Warehouse 13 would cost 917 wood, within existing 1,900 capacity. Prices through the ninth purchase stay identical. At every aligned granary/warehouse owned count from 0 through 499, each proposed next storage cost fits the current matching food and wood capacities. This supplies a reachable expansion ladder; an imbalanced settlement may need to expand its other storage first.

This solves storage's self-blocking curve, not unlimited growth for other buildings. Every future authored purchase still needs a reachable price/capacity path. The defensive 500-building limit is not a content target.

Chapter Two's baseline needs only three warehouses: two supply 400 wood/320 stone capacity for the mill; three supply 550/440 for the waystation. Its first granary supplies 250 food capacity and its first library supplies 160 knowledge capacity. Packing increases goods storage before the 80- and 100-plank goals.

## Numerical feasibility audit

A disposable model used the current pure engine for raw production, personal tasks, capacities, and warehouse purchases, with the proposed chapter rules layered on top. It used 0.25-second waits for raw shortages and explicit recipe/journey work intervals. It changed no game source, save, or server.

Assumptions:

- Just-chartered population 12; 4 cottages, 3 farms, 3 lumberyards, 2 quarries, 1 library, 1 granary, 1 warehouse.
- Empty raw and goods stores; existing and proposed Fellowship bonuses zero.
- Ordinary allocation: 2 farmers, 4 woodcutters, 2 stoneworkers, 2 scholars.
- One artisan during crafting and two crew during journeys, alternating; total assignments never exceed 12.
- Personal gathering targets shortages, with personal study during crafting/travel. Costs, reserves, and storage limits are enforced.
- The connection remains healthy with uninterrupted lease renewals. Long recipe/journey intervals represent connected work, not offline elapsed time.
- Required batches finish before associated journeys or restorations. No extra population, gifts, or delivery rewards are needed.

| Milestone | Cumulative connected time, rounded |
| --- | ---: |
| Camp and workshop built | 0:39 |
| Old Road surveyed | 2:33 |
| Personal crossing restored | 6:05 |
| Riverbank surveyed | 9:45 |
| Mill surveyed | 15:49 |
| Personal mill restored | 25:09 |
| Waystation established | 34:27 |

These are scripted feasibility measurements from the charter onward, not player completion promises. The new systems are a numerical draft, not production code. Bigger crews, more artisans, existing buildings, and bonuses alter this route. Human decisions and less efficient allocations can extend it. An initial human playtest target is 35–60 connected minutes, with the first discovery within a few minutes.

The model checked the storage tail at all 500 purchasable owned counts. It does not validate every strategy, migration, concurrent interaction, or event-boundary implementation. Those need the later acceptance checks. Feasibility does not establish enjoyment.

## Interface and feedback

Keep existing raw resource cards, personal task, and top-level objective. Reveal Workshop and Frontier controls when available. The settlement remains usable while a party runs.

Frontier uses a compact route diagram and location cards. Each shows status, prerequisite, supply cost, crew availability, work remaining, and reward. Restoration changes the place's icon and description. A stable party status line carries crew count, progress, and pause.

Workshop shows the recipe, artisans, input/output rates, reserves, order, and pause reason. At least one use for each good is visible when it unlocks. The objective points out capacity deficits before impossible waits.

Use the existing Red Hat palette, fonts, keyboard/touch controls, reduced motion, and smooth bounded predictions. Restore focus after final layout population, retain details, and keep scroll position stable. New views must work at 390 px width and 1024 × 600.

Return summaries describe only work earned during granted connected time. An offline party says it is paused; it never advertises a wall-clock arrival that passed while disconnected.

## Preservation and implementation boundaries

These boundaries govern the implementation. Deployment follows the documented backup, migration, Worker, and Pages release sequence.

Supported saves retain identity, credentials, roles, resources, buildings, workers, personal task, milestones, and Fellowship history. A migration initializes goods, partial recipe work, research, discoveries, and journey/receipt state without resets or installation-gap gains. Already-chartered players receive the new objective after a compatible client loads.

Assignments, spending, work, and claims remain server-authoritative in the existing serialized mutation/retry discipline. Old clients cannot bypass combined allocation or overwrite new fields. Require a refresh where an old client's prediction cannot safely understand the new state.

Personal transitions are atomic and retry-safe. Goods contributions extend the existing guarded shared contribution transaction. Freeze global bonuses per confirmed personal interval. Social reads never renew gameplay leases.

## Acceptance checks before release

1. Follow a legal opening path to the charter, then finish Chapter Two from empty stores with 12 settlers and zero shared bonuses. Verify every required cost fits an achievable capacity.
2. Compare long granted updates with partitioned updates across crafting completions, reserves, shortages, storage filling, crew return, and journey completion.
3. Enforce the combined population invariant through assignment, release, pause, completion, refresh, and takeover.
4. Lose committed departure, restoration, contribution, or claim replies; exact retries cannot duplicate costs or rewards.
5. Verify paid journey pauses/resume, explicit cancellation, and no gap-time earnings after grace expiry for every activity.
6. Exercise full stores, reserves, recipe switches, crew/artisan changes, and blocked reward claims. Balances stay nonnegative, bounded, and recoverable.
7. Race shared completions, join after completion, and visit offline settlements. Rewards apply once without skipping personal progress or exposing private data.
8. Preserve representative new, mid-chapter, chartered, heavily built, and suspended accounts through supported migrations; preserve unsupported saves visibly.
9. Check the opening and new chapter at phone/small-monitor sizes, both themes, keyboard/touch, reduced motion, stable scrolling, and refresh recovery.
10. Human-playtest pacing, idle stretches, allocation chores, goods clarity, mill value, and delivery usefulness before treating draft timings as settled balance.

## Implementation sequence

1. Storage reachability and save/protocol migration boundaries.
2. Goods, workshop, research, and combined allocation.
3. Personal surveys, restorations, waystation, and delivery receipts.
4. Frontier/workshop interface, objectives, and saved visit details.
5. Optional Fellowship facilities and goods contributions.
6. Economy, migration, concurrency, interface, and human-playtest checks; then the existing documented release procedure.

## Research background

These inspirations do not establish Redleaf's proposed costs or pacing as playtested:

- [Trimps](https://github.com/Trimps/Trimps.github.io/blob/master/config.js): destinations, permanent unlocks, and optional constraints give preparation a purpose.
- [Kittens Game research](https://github.com/nuclear-unicorn/kittensgame/blob/master/js/science.js) and [crafting](https://github.com/nuclear-unicorn/kittensgame/blob/master/js/workshop.js): technologies and processing keep earlier resources relevant.
- [A Dark Room expeditions](https://github.com/doublespeakgames/adarkroom/blob/main/script/path.js): a settlement supports journeys into a larger world.
- [Idle Clans developer description](https://www.idleclans.com/press): personal activity and shared facilities reinforce each other.
