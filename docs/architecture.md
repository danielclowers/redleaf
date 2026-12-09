# Architecture and implementation plan

Redleaf ships as a static Vite/TypeScript client on GitHub Pages and a request-driven Cloudflare Worker backed by D1. No authoritative game state lives in browser storage. The client uses the same pure engine for temporary predictions; only confirmed Worker snapshots are durable.

## Implementation sequence

1. Establish content definitions, a deterministic economy, and versioned save types.
2. Test production, costs, population, allocation, unlocks, and a reachable settlement charter.
3. Implement D1 migrations, revision-guarded transactions, sequenced requests, and active-session fencing.
4. Add GitHub OAuth, an invitation list, and a local-only development identity.
5. Build and browser-test the compact interface and play through the opening arc.
6. Create the dedicated Worker/database and GitHub repository; deploy and verify live behavior.

## Boundaries

- `src/game/`: pure simulation, content, progression, and shared protocol types.
- `src/server/`: HTTP, authentication, persistence, and server time accounting.
- `src/client/`: DOM interface, connection management, action queue, and prediction.
- `migrations/`: versioned D1 schema.
- `tests/`: engine and real Worker/D1 integration tests.
- `e2e/`: browser interaction and responsive/theme checks.

## Identity and cross-origin sessions

The primary account flow is single-use invite code registration with a chosen unique name and password. Names are normalized and reserved separately from immutable player IDs. Credentials use salted PBKDF2 followed by a server-only HMAC pepper, with bounded attempts. Registration, code consumption, save creation, and membership are one guarded D1 batch. Recovery targets a specific existing player and cannot bypass suspension or membership removal. Credential changes fence concurrent logins and revoke other authentication sessions.

A Redleaf authentication popup on the Worker origin sets a Secure, HttpOnly cookie and returns an opaque token via postMessage to the exact frontend origin. The frontend verifies both origin and popup identity, then holds the bearer token only in memory. A returning-player hint triggers exact-origin JSON POST /auth/resume with credentials included. Browsers blocking third-party cookies can use Resume settlement to reopen the first-party popup. Auth credentials never enter URLs or browser storage. The same-origin popup may POST only /auth/login and /auth/register; API mutation Origin checks remain restricted to the configured frontend.

Legacy GitHub OAuth with state and PKCE remains optional for existing settlements to add a password after proving ownership. Its immutable provider ID preserves the existing administrator role, but names and newly issued codes never grant that role. See [accounts.md](accounts.md) for hashing constraints, one-use invite/recovery semantics, and operations.

## Transactions and concurrency

Each save row holds the economy, active session ID, revision, sequence number, and last accepted request digest/result. A single conditional SQL UPDATE atomically commits the full mutation and retry receipt. Requests carry a session ID, expected revision, and increasing sequence. An exact retry returns the same receipt; a changed request reusing a sequence is rejected. Stale revisions return a fresh snapshot without applying the submitted action. Acquisition and explicit takeover use conditional updates; old session IDs can never mutate after takeover. Gameplay-session acquisition has its own idempotency key. The tab UUID survives refresh in sessionStorage alongside a nonsecret returning-player hint; neither value authorizes API access. BroadcastChannel discovery separates duplicated tabs that inherit sessionStorage. Without BroadcastChannel, only an actual reload reuses the identifier. A same-tab acquisition returns production accrued through the prior lease without changing the saved revision or extending time; an immediate sequenced heartbeat commits it once and renews contact.

Time is server-controlled. A request accrues at most the previously granted 20-second active interval, then renews that interval. Normal heartbeat interval is 8 seconds. An abrupt disconnect may earn at most 20 seconds after its last accepted contact. Reconnection never accrues the expired gap. Session acquisition does not grant time while signed out. The work action records one selected resource (or null to stop) and grants no immediate reward. Personal production is 2/s, added to worker rates during the same server-time accrual. Repeating or retrying a selection cannot accelerate production. The original click-reward action is retired and rejected by the server before the shared economy is enabled; the interface sends task selections. A batch contains at most 40 ordered intentions.

The client serializes requests, retains an ambiguous request for exact retry, and stops predictions when its active interval expires. Predictions are reconciled from authoritative snapshots. A schema version is distinct from the monotonically increasing database revision. Unsupported saves fail visibly rather than reset.

## Prediction and recovery

The client holds one request in flight and keeps its exact body for ambiguous retries. It predicts queued intentions over a cloned confirmed snapshot. Resource displays round down to avoid advertising an unaffordable purchase, and only confirmed database snapshots are durable. The server returns per-action rejection messages and an updated snapshot; it can accept valid actions in the same bounded batch as rejected ones. No client balance or claimed elapsed duration is accepted.

Live resource counters and storage/population bars paint on `requestAnimationFrame` using the same bounded prediction. Resource amounts show tenths, with cached number formatters and DOM references; unchanged text is not rewritten. Controls, affordability, construction calculations, and connection notifications retain their 250 ms update cadence. Animation adds no requests and stops in hidden views, for reduced-motion preferences, when nothing is advancing, or at the granted interval's end. Spending and authoritative corrections apply directly rather than tweening through invented balances.

The receipt covers only the last successful mutation. An older retry after a newer request is rejected as stale, so it cannot repeat an action. The client sends only one mutation at a time, making this bounded receipt sufficient. Takeover clears the prior receipt and changes the fenced session ID atomically. A duplicate acquisition returns its existing session without extending its lease.

During a network error, retries wait at least 3 seconds. The UI stops predicting beyond the confirmed interval. An expired receipt can be reconciled and followed immediately by a fresh heartbeat without awarding the intervening gap. Closing a browser is not assumed to deliver a final request; explicit sign-out performs a sequenced pause before revoking the current token.

## Persistence and migrations

The persisted schema contains players, invitations, hashed authentication sessions, short-lived OAuth states, and one save row per player. Tokens are generated from 256 bits of cryptographic randomness; only SHA-256 hashes are stored. OAuth code verifiers are retained briefly server-side and consumed once. Invitation claim, player creation, and initial save creation run in a D1 batch; the insert itself rechecks availability to prevent a racing claim.

Save schema v2 explicitly migrates v1 JSON by initializing independent chapter state while preserving every original progression field. Unknown versions fail closed. `readSave` is the explicit validation/migration boundary and rejects unknown future versions and invalid numeric/allocation bounds without overwriting the row. Future structural changes require real transformations and tests before bumping the schema. Database changes use numbered SQL migrations, independently tracked by D1.

Pure engine tests cover formula behavior and charter reachability. Integration tests run the compiled production Worker in Miniflare with disposable D1 and mocked GitHub provider responses. Browser tests use the local-only development identity, exercise actual controls, and check both themes and a 390 px viewport. Live GitHub authorization remains an account-owner browser check; mocked OAuth tests do not establish that provider credentials are configured correctly.

See `deployment.md` for live resource identifiers, release ordering, quotas, and verification evidence.

Original schema-version-1 saves are normalized in memory with gathering: null when the additive task field is absent. Every balance, worker, building, and milestone is preserved; the next accepted save persists the extension. Existing readers tolerate the additive field. No SQL migration or player reset is required.

## Cooperative multiplayer

The same D1 database contains fellowship membership, projects, immutable contribution receipts, messages, and activity. Contributions use a guarded multi-statement transaction that atomically debits the personal save and credits the project; gameplay and contributions share a single client mutation queue. A fresh internal execution marker gates every transaction statement, avoiding the D1 zero-row-CAS trap. Worker rewards are frozen per personal production interval. Social polling and observer presence never renew another settlement’s lease. Explicit visit projections exclude balances and private persistence/session fields. See [multiplayer.md](multiplayer.md) for protocol, presence, access removal, and future WebSocket migration details.

## River Road state and compatibility

`src/game/chapter.ts` contains chapter content, typed actions, validation, and event-boundary integration. The raw economy remains in engine.ts; its analytical population calculation runs between crafting input/output and journey completion boundaries. Prediction and server accrual use the same implementation. All ordinary jobs, artisans, and reserved crew share the population invariant. Delivery rewards are retained in one bounded pending receipt until an atomic full claim fits storage.

Migration 0004 adds two communal projects and a permanent frontier-unlocked flag; it does not rewrite identity or save rows. Supported v1 saves normalize to v2 when loaded and persist through the existing revision-guarded mutation. New API clients send `X-Redleaf-Client: 2`; authenticated older clients receive 426 with a refresh instruction. CORS explicitly allows the header. New utility bonuses are stored inside chapter state and refreshed after accrual for the next granted interval, so completed facilities do not change previous work.

Rollback requires a v2-compatible Worker; the original Worker cannot read newly persisted v2 saves. Preserve the pre-release database export and prefer a forward fix. Do not deploy the old Worker blindly or restore a database over newer player progress.
