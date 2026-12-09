# Redleaf game design

Redleaf is a compact, text-first settlement incremental game. You arrive at a clearing with two settlers and enough shelter for four. Start foraging for food or chopping timber with one click, let the selected task run, then build a farm and assign the first workers. Expand housing and storage to attract settlers. Discover stoneworking, establish a library, and research a settlement charter.

Signing the charter opens [Chapter Two: The River Road](chapter-two-design.md): peaceful surveys, a workshop, planks and provisions, research, personal restorations, and repeatable waystation deliveries. All activities retain connected-only progress. Personal chapters remain solo-accessible; two optional Fellowship facilities improve crew and artisan work rates. The original three shared projects retain their worker bonuses.

Population grows toward housing capacity when there is enough food in storage. Food is a growth gate, not an ongoing upkeep drain; this avoids starvation traps and lets players recover by manual gathering. Production buildings improve assigned workers, while storage buildings expand resource caps. Workers are reassigned freely and cannot exceed whole available settlers.

New systems appear through permanent earned milestones. The next objective is always visible. Detailed formulas and initial pacing targets are in `balancing.md`.

## Work and feedback

Personal work is a persistent selection, not a repeated-click reward. One resource receives 2/s until the player stops or switches tasks. Starting, stopping, or repeating the selection grants no instant resources. Workers produce independently and keep working while the personal task changes. Full storage suspends gains, and production resumes when supplies are spent. The task persists across refresh; the connected-time limit still applies.

The game uses the page as a control surface: large resource counters and storage bars at the top, a distinct active-task button and rate breakdown, construction cards with visible costs/readiness/countdowns, a separate workforce panel, and a filtered chronicle. Prices and countdowns update as production runs. Affordability uses both color and text. Details remain available by touch and keyboard, and reduced-motion preferences are respected. The design borrows the reference’s clear hierarchy while retaining Redleaf’s own symbols, content, and layout.

## Red Hat themes

The light and dark schemes follow Red Hat's [color](https://www.redhat.com/en/about/brand/standards/color) and [typography](https://www.redhat.com/en/about/brand/standards/typography) guidance for this game shared among coworkers. Light uses white and gray-10 surfaces with gray-95 text; dark uses gray-95, gray-90, and gray-80 surfaces with light neutral text. Red Hat red (`#ee0000`) marks primary actions, selected controls, the leaf, and restrained structural accents. Small red text uses a lighter tint in dark mode and a darker shade in light mode for contrast. Success-green marks positive status and gains, interaction-blue marks links and focus, yellow marks warnings, and danger-orange marks authentication errors. Resource accents use teal, purple, and neutral grays.

Both the game and Worker authentication pages use the shared palette in `src/brand.ts`. Red Hat Display provides headings, controls, and large numeric displays; Red Hat Text provides body copy and small labels. Tabular figures keep amounts stable without using a code font for game statistics. The licensed variable fonts are self-hosted under `public/fonts/`. The game remembers the selected theme, updates browser chrome, and passes that selection into the registration/sign-in popup, which also has its own theme switch. This styling adds no progression mechanics or rewards.

## Online play

An open, connected session progresses automatically, including a background tab that can maintain contact. Heartbeats occur every 8 seconds and grant a 20-second active interval. After suspension or disconnection, accrual is bounded by that prior interval; the expired gap is never awarded on return. Closing abruptly may leave up to 20 seconds of grace. Signing out pauses immediately when its request reaches the server. A second tab or device must explicitly take over an active session.

## Fellowship

Invited players share an optional cooperative fellowship alongside their personal settlements. See who is online, visit read-only settlement profiles, leave messages, and fund three shared construction projects. Each completed project adds 5% worker production for members, up to 15%; personal gathering remains unchanged. Contributions are capped at available resources and the remaining requirement, with a default 10-food reserve. See [multiplayer.md](multiplayer.md) for project requirements and multiplayer rules.
