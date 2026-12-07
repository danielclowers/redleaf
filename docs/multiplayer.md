# Fellowship multiplayer

Redleaf keeps personal settlements independent and adds one private fellowship for invited players. Existing approved accounts are enrolled by migration; newly invited accounts join at their first sign-in. Participation in projects is optional. Personal buildings, workers, tasks, storage, milestones, and the charter remain individual.

## What players can do

Open **Fellowship** in the header to see online/away/offline players, visit their settlements, contribute supplies, leave messages, and read shared history. Settlements keep producing while their owners view the fellowship. Visits show the last confirmed buildings, worker assignments, production, population, and discoveries; visits never mutate saves or advance another player's clock. Balances, authentication data, retry receipts, and session fencing fields are excluded from the visit response.

There are three sequential projects with fixed requirements. Group size does not move a target after contributions start.

| Project | Food | Wood | Stone | Knowledge | Reward |
| --- | ---: | ---: | ---: | ---: | --- |
| Common Workshop | 100 | 200 | — | — | +5% worker production |
| Fellowship Kitchen | 400 | 300 | 150 | — | Another +5% |
| Reading Room | — | 600 | 400 | 200 | Another +5% |

Rewards add to a maximum of 15% and multiply existing worker yields. Personal gathering remains 2/s. Current members receive all completed-project benefits, including after joining or being restored. Removing membership ends future bonus intervals. Completion does not rewrite anyone else's save: each interval accrues using its previously frozen bonus, then adopts the current benefit for the next accepted interval. This prevents retroactive gains, offline catch-up, and save conflicts for other players.

Choose a resource and **10**, **25**, or **Max**. The preview shows a maximum debit and the balance retained. Keep 10 food is enabled by default. The server accepts only whole available resources, capped by that request's maximum, the reserve, and the project's remaining requirement. Another player's contribution can reduce the accepted amount. A zero contribution is rejected. Contributions are final; the immutable ledger and activity feed record who contributed what. Completed projects award their benefit exactly once.

Messages are plain text, 1–300 characters, limited to one accepted message per account every three seconds. The view shows the latest 50 messages and events; history remains in D1. Markup is escaped on display. A lost send reply can be retried with its original message ID without posting twice. Drafts remain intact when social information refreshes.

## Presence and transport

HTTP polling is deliberate for this first small private group. The fellowship view refreshes every eight seconds while open and visible, and every twenty seconds otherwise. Existing gameplay heartbeat timestamps provide playing presence. A separate presence request reports visibility transitions; observers without a live gameplay lease report every fifteen seconds. It never extends a gameplay lease or writes a save. An account is online/away if its most recent contact is within 35 seconds; away is a visibility hint, not a judgment based on clicks. Browser suspension can eventually make it offline. Multiple devices share an account-level hint from the most recent visibility report.

Presence becomes unknown when the local fellowship snapshot is more than 35 seconds old. Social request failures are reported separately and do not interrupt the gameplay save queue. A second device can browse, message, and visit while the active device plays; spending a settlement's resources still requires that device's gameplay session.

No continuously running loop, new service, new OAuth scope, additional credential, WebSocket, or paid plan is required. If polling latency or scale becomes a problem, add a Durable Object as a hibernating WebSocket event distributor. D1 must remain the authoritative economy store so debits and shared credits stay in one transaction. Use short-lived tickets sent after opening the socket, never a bearer token in a URL. Events should trigger reconciliation from canonical database state.

## Atomic contribution protocol

The ordinary gameplay save, project counter, contribution ledger, retry receipt, completion event, and fellowship reward all reside in the same D1 database.

1. The client drains any pending or ambiguously acknowledged gameplay request before donating. Gameplay and contributions share one in-flight mutation queue. While a contribution is unresolved, new gameplay spending is disabled and existing production continues within its lease.
2. Each contribution has a fresh durable command UUID. Retries retain the exact request. The server binds it to the authenticated player and hashes the project, resource, requested cap, and reserve policy. Reusing it for a changed intention is rejected.
3. The server validates membership, the active gameplay session, expected save revision/sequence, and the earliest incomplete project. It accrues only the previously granted personal interval and derives the debit itself.
4. A single D1 batch transaction conditionally inserts a ledger marker against the save revision/session/sequence, project revision, membership, and unsuspended account. Each execution has a fresh internal attempt UUID. Every following write is gated on that exact attempt marker.
5. The transaction debits the player's save, advances its revision/sequence, credits the project, records activity, and, if finished, awards the bonus and uniquely keyed completion event. Any SQL failure rolls back all effects. A zero-row conditional insert makes every later write a no-op: D1 does not treat a zero-row UPDATE as an aborted transaction.
6. The durable receipt returns the exact canonical snapshot and accepted amount for retries, even after later gameplay. A prior command's row cannot authorize another execution because the attempt UUID is different. Project-only contention may retry internally up to three times under the original spending cap. Personal save conflicts return a fresh snapshot and require reconciliation rather than repeating a debit blindly.

Ordinary gameplay retains its existing last-request digest format for compatibility during rollout. Its save CAS competes with the contribution CAS, so only one mutation of a given player revision wins. Retired click-reward actions are explicitly rejected by the server; selecting persistent work cannot earn instant rewards.

## Administration and revocation

Only the configured immutable administrator GitHub ID can manage membership. The in-game management panel generates one-use invite codes for player-chosen names/passwords, issues recovery codes, removes members, suspends accounts, and restores access. GitHub authorization is not required for new players. See [accounts.md](accounts.md). The administrator cannot remove or suspend itself through this API.

- **Remove:** hides the settlement and prevents fellowship reads, visits, messages, contributions, and future bonus intervals. Solo gameplay and existing progress remain available.
- **Suspend:** additionally blocks existing bearer sessions, cookie resume, and new sign-ins. Progress remains stored.
- **Restore:** restores fellowship membership and clears suspension. An unexpired authentication session can work again.

Deleting an invitation does not revoke a registered identity. A removed member is not silently re-enrolled on its next login. No regular member can invoke the administrator endpoint. The public Worker never exposes the loopback-only fixture login used by browser tests.

## Validation

Compiled Worker tests use disposable Miniflare D1 databases. They cover additive migration of a populated save, private projections, presence without lease renewal, concurrent duplicates, changed command IDs/payloads, competing spends, final-unit races, reserve and remainder limits, all three projects, transaction rollback, frozen bonus intervals, old-session fencing, messages, removal, suspension, restoration, and retired click rewards.

The multiplayer browser scenario uses separate accounts and browser contexts. It checks roster, read-only visits, escaped chat, drafts surviving polling, lost contribution replies and exact retries, refresh recovery, observer access without takeover, dark/light layouts at desktop and 390 px, and saving during social failures. Live GitHub authorization still belongs to the account owners; tests use only local fixture identities.
