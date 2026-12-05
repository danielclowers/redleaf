# Redleaf game design

Redleaf is a compact, text-first settlement incremental game. You arrive at a clearing with two settlers and enough shelter for four. Gather food and timber, build a farm, and assign the first workers. Expand housing and storage to attract settlers. Discover stoneworking, establish a library, and research a settlement charter.

The first version ends its guided arc at the charter. The economy remains playable afterward. Iron, Gold, combat, military buildings, equipment, achievements, guilds, and Legacies are future content and stay hidden.

Population grows toward housing capacity when there is enough food in storage. Food is a growth gate, not an ongoing upkeep drain; this avoids starvation traps and lets players recover by manual gathering. Production buildings improve assigned workers, while storage buildings expand resource caps. Workers are reassigned freely and cannot exceed whole available settlers.

New systems appear through permanent earned milestones. The next objective is always visible. Detailed formulas and initial pacing targets are in `balancing.md`.

## Online play

An open, connected session progresses automatically, including a background tab that can maintain contact. Heartbeats occur every 8 seconds and grant a 20-second active interval. After suspension or disconnection, accrual is bounded by that prior interval; the expired gap is never awarded on return. Closing abruptly may leave up to 20 seconds of grace. Signing out pauses immediately when its request reaches the server. A second tab or device must explicitly take over an active session.
