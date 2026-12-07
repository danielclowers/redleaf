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

Use GitHub OAuth with state and PKCE; ask for no repository permissions. Authorize the bootstrap administrator by immutable GitHub ID, and invite other GitHub usernames before first sign-in. Bind an invitation to the immutable provider ID when claimed. Each player owns exactly one save.

A top-level authentication popup uses a Secure, HttpOnly, SameSite=None session cookie on the Worker origin. The short-lived OAuth state cookie remains SameSite=Lax. It returns the opaque session token using `postMessage` to the exact configured frontend origin. The client validates both the popup source and Worker origin, then holds its bearer token only in memory. On refresh, a returning-player hint triggers an exact-origin, JSON POST to /auth/resume with credentials included. A valid cookie restores the in-memory token. If the browser blocks third-party cookies, Resume settlement reopens the top-level popup, which can resume the Worker session without another GitHub authorization. Only those authentication endpoints allow credentialed CORS. No credential is passed through a URL, localStorage, or sessionStorage. Mutation endpoints require the configured Origin, JSON, and a bearer token; OAuth callbacks use state verification.

## Transactions and concurrency

Each save row holds the economy, active session ID, revision, sequence number, and last accepted request digest/result. A single conditional SQL UPDATE atomically commits the full mutation and retry receipt. Requests carry a session ID, expected revision, and increasing sequence. An exact retry returns the same receipt; a changed request reusing a sequence is rejected. Stale revisions return a fresh snapshot without applying the submitted action. Acquisition and explicit takeover use conditional updates; old session IDs can never mutate after takeover. Gameplay-session acquisition has its own idempotency key. The tab UUID survives refresh in sessionStorage alongside a nonsecret returning-player hint; neither value authorizes API access. BroadcastChannel discovery separates duplicated tabs that inherit sessionStorage. Without BroadcastChannel, only an actual reload reuses the identifier. A same-tab acquisition returns production accrued through the prior lease without changing the saved revision or extending time; an immediate sequenced heartbeat commits it once and renews contact.

Time is server-controlled. A request accrues at most the previously granted 20-second active interval, then renews that interval. Normal heartbeat interval is 8 seconds. An abrupt disconnect may earn at most 20 seconds after its last accepted contact. Reconnection never accrues the expired gap. Session acquisition does not grant time while signed out. The work action records one selected resource (or null to stop) and grants no immediate reward. Personal production is 2/s, added to worker rates during the same server-time accrual. Repeating or retrying a selection cannot accelerate production. The original click-reward action is retired and rejected by the server before the shared economy is enabled; the interface sends task selections. A batch contains at most 40 ordered intentions.

The client serializes requests, retains an ambiguous request for exact retry, and stops predictions when its active interval expires. Predictions are reconciled from authoritative snapshots. A schema version is distinct from the monotonically increasing database revision. Unsupported saves fail visibly rather than reset.

## Prediction and recovery

The client holds one request in flight and keeps its exact body for ambiguous retries. It predicts queued intentions over a cloned confirmed snapshot. Resource displays round down to avoid advertising an unaffordable purchase, and only confirmed database snapshots are durable. The server returns per-action rejection messages and an updated snapshot; it can accept valid actions in the same bounded batch as rejected ones. No client balance or claimed elapsed duration is accepted.

The receipt covers only the last successful mutation. An older retry after a newer request is rejected as stale, so it cannot repeat an action. The client sends only one mutation at a time, making this bounded receipt sufficient. Takeover clears the prior receipt and changes the fenced session ID atomically. A duplicate acquisition returns its existing session without extending its lease.

During a network error, retries wait at least 3 seconds. The UI stops predicting beyond the confirmed interval. An expired receipt can be reconciled and followed immediately by a fresh heartbeat without awarding the intervening gap. Closing a browser is not assumed to deliver a final request; explicit sign-out performs a sequenced pause before revoking the current token.

## Persistence and migrations

The persisted schema contains players, invitations, hashed authentication sessions, short-lived OAuth states, and one save row per player. Tokens are generated from 256 bits of cryptographic randomness; only SHA-256 hashes are stored. OAuth code verifiers are retained briefly server-side and consumed once. Invitation claim, player creation, and initial save creation run in a D1 batch; the insert itself rechecks availability to prevent a racing claim.

Save schema v1 has no historical predecessor. `readSave` is the explicit validation/migration boundary and rejects unknown future versions and invalid numeric/allocation bounds without overwriting the row. Future structural changes require real transformations and tests before bumping the schema. Database changes use numbered SQL migrations, independently tracked by D1.

Pure engine tests cover formula behavior and charter reachability. Integration tests run the compiled production Worker in Miniflare with disposable D1 and mocked GitHub provider responses. Browser tests use the local-only development identity, exercise actual controls, and check both themes and a 390 px viewport. Live GitHub authorization remains an account-owner browser check; mocked OAuth tests do not establish that provider credentials are configured correctly.

See `deployment.md` for live resource identifiers, release ordering, quotas, and verification evidence.

Original schema-version-1 saves are normalized in memory with gathering: null when the additive task field is absent. Every balance, worker, building, and milestone is preserved; the next accepted save persists the extension. Existing readers tolerate the additive field. No SQL migration or player reset is required.

## Cooperative multiplayer

The same D1 database contains fellowship membership, projects, immutable contribution receipts, messages, and activity. Contributions use a guarded multi-statement transaction that atomically debits the personal save and credits the project; gameplay and contributions share a single client mutation queue. A fresh internal execution marker gates every transaction statement, avoiding the D1 zero-row-CAS trap. Worker rewards are frozen per personal production interval. Social polling and observer presence never renew another settlement’s lease. Explicit visit projections exclude balances and private persistence/session fields. See [multiplayer.md](multiplayer.md) for protocol, presence, access removal, and future WebSocket migration details.
