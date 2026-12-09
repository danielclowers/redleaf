# Roadmap

## First pass — implemented; live verification in progress

- Deterministic economy, sustained start/stop gathering, independent workers, population, storage, and a settlement charter.
- Progressive compact interface, keyboard controls, touch-accessible explanations, dark/light themes.
- Invitation-only GitHub sign-in, authoritative D1 saves, retries, revision guards, and session takeover.
- Engine/integration/browser checks and GitHub Pages + Worker deployment.

Local verification, GitHub Actions, Pages publication, OAuth configuration, and production browser/API smoke checks pass. The owner has confirmed live sign-in and gameplay; same-tab refresh recovery passes automated regressions and awaits the owner's live confirmation; follow `deployment.md` for evidence.

## Fellowship — implemented and deployed

- Online/away/last-seen roster and read-only settlement visits.
- Three sequential cooperative projects, safe resource contributions, and permanent worker bonuses.
- Persistent messages, contribution history, and an activity feed.
- Administrator invitations, removal, suspension, and restoration.
- Independent social polling with gameplay-session fencing and atomic D1 contributions.

64 engine/Worker tests and all three Chromium scenarios pass locally and in GitHub Actions. The migration, Worker, and GitHub Pages build are deployed; public browser/API smoke checks pass. See [deployment.md](deployment.md) and [multiplayer.md](multiplayer.md).

## Invite-code accounts — implemented and deployed

- One-use invite codes with player-chosen names and passwords; no GitHub authorization required for new players.
- Existing-account conversion without resetting saves or administrator access.
- Expiring/revocable codes, targeted recovery, credential fencing, and sign-in throttling.
- Redleaf first-party authentication popup with optional legacy GitHub ownership recovery.

76 engine/Worker tests and all four browser scenarios pass locally and in CI. The migration, password secret, Worker, and Pages release are deployed; public portal/password-verifier/browser checks pass.

## Chapter Two — implemented; release verification in progress

[The River Road](chapter-two-design.md) adds peaceful exploration, planks and provisions, personal restorations, repeatable deliveries, and optional Fellowship facilities. Production, crafting, and travel retain connected-only progress. Personal chapters remain completable alone. The design records costs, a numerical feasibility audit, preservation requirements, and acceptance checks. See deployment.md for release verification.

## Later

1. Playtest Chapter Two pacing and the usefulness of its delivery exchanges before adding further regions.
2. Achievements and Legacies, balanced around a complete repeatable arc.
3. Richer statistics and optional leaderboards.
4. Standing worker pledges and further cooperative goals after playtesting.
5. Hibernating WebSocket notifications if latency or scale warrants them.

Do not expose placeholders for deferred gameplay.
