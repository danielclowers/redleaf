# Deployment and verification

## Provisioned resources

| Component | Address / identifier |
| --- | --- |
| Repository | https://github.com/danielclowers/redleaf |
| GitHub Pages | https://danielclowers.github.io/redleaf/ |
| Worker | https://redleaf-api.guild-api.workers.dev |
| D1 database | `redleaf` / `2c553849-b27e-4256-be44-7492ec1acb53` |
| Administrator | GitHub ID `119876664` |

The D1 schema has been applied to the dedicated production database. The Worker health endpoint verifies the binding and reports whether authentication is configured, including a separate password-authentication flag. Legacy GitHub OAuth remains optional for existing-account recovery. It exposes no credential values or save contents. Workers observability is disabled to avoid unnecessary runtime data collection in this small private game.

## Verification results — December 5, 2026

- Type checking and the production frontend/Worker builds passed.
- 48 engine and compiled Worker/D1 integration tests passed, including OAuth state/PKCE, invitations, cross-player isolation, invalid actions, gathering limits, exact retries, simultaneous conflicts, session takeover, expired intervals, and unsupported-save preservation.
- Two Chromium scenarios passed with a dedicated disposable test database: opening gameplay, a deliberately lost task-start response after commit, exact retry, sustained gathering without repeated clicks, stopping and switching tasks, purchase quantities, worker production, building details on touch layouts, automatic same-tab refresh recovery, blocked-cookie popup recovery, duplicated-tab fencing, explicit takeover, a single takeover notice, saved active-task recovery, chronicle filters, sign-out, themes, keyboard field notes, and a 390 px viewport.
- The live Worker health check confirms D1 access. Development authentication is restricted to loopback and is absent from the production configuration.
- [GitHub Actions verification and Pages deployment](https://github.com/danielclowers/redleaf/actions/runs/47584501327) succeeded for interface/task commit `15b2476`.
- The published Pages URL returns HTTP 200. A separate Chromium check of the actual published site confirmed loaded assets, the production sign-in button, absence of development sign-in, successful cross-origin API health access, no page errors, and a usable 390 px layout. The redesigned release was additionally checked in production Chromium: its application code matches the tested build, the new tab identity is present, the actual cross-origin resume request succeeds, and a missing cookie produces an enabled Resume settlement fallback. Separate late-game UI fixture checks found no page or resource-card overflow at 390, 768, 1024, 1280, and 1440 px with all four resources unlocked.
- Live Worker smoke checks passed: database health 200, unauthenticated save access 401, development-login rejection 404, permitted-origin preflight 204, and untrusted-origin rejection 403 without CORS permission. The deployed /auth/resume endpoint also passed missing-cookie recovery, credentialed CORS, and missing/untrusted-origin rejection.
- The interface/start-stop Worker deployment is version `1b32614e-a128-4120-8580-089e152f4b04`. OAuth secrets remain configured without their values being shared in chat.
- The live health check now reports `authenticationConfigured: true`, and the production sign-in button opens GitHub successfully. Secret-name verification confirms both required bindings exist. The owner confirmed successful live sign-in and gameplay. A read-only aggregate D1 query also confirmed a progressed save. Same-tab refresh recovery subsequently passed Worker/D1 and Chromium regressions, including the optional cookie path and popup fallback. Owner confirmation of the deployed refresh correction remains pending. Mocked provider tests do not substitute for live authorization.

The owner’s next live check should cover the revised interface, one-click start/stop tasks, and recovery of progress/task selection after refresh. Local gameplay reached a farm and its first assigned worker in about 17 seconds; the updated deterministic path also requires a first farm within 30 simulated seconds.

## Red Hat themes — December 7, 2026

Light and dark themes now share Red Hat palette tokens across the game and nonce-protected Worker authentication pages. Red Hat Display and Text variable fonts are self-hosted with their original license. The game remembers the theme, updates browser chrome, and opens the account popup in the selected scheme; the popup also has a theme switch. No database, account, gameplay, or secret migration was required.

Local validation passed all 76 engine/Worker/D1 tests and all four Chromium scenarios, including inherited popup themes, registration, recovery, multiplayer, and saved progress. Separate disposable late-game previews verified both themes at 390, 768, 1024, 1280, and 1440 px without page/resource-card overflow, confirmed font loading, and measured at least 4.5:1 contrast for the checked normal text, status, link, resource-label, and primary-button pairs. Large red headlines use the separate large-text contrast threshold. Worker version `71ff808d-48f5-4064-a67b-b3c53f1054b3` is deployed and its health check passes. [GitHub verification and Pages deployment](https://github.com/danielclowers/redleaf/actions/runs/47925899148) succeeded for source commit `0b8412c7de4cca0cc359be9c0eaf807e6016bd41`. A production Chromium check confirmed the published bundle matches the verified build, both game themes and browser chrome update correctly, both self-hosted fonts load in the game and cross-origin popup, the popup inherits light mode and switches to dark, invite entry remains available, resume succeeds through the actual cross-origin fallback, and the 390 px layout has no overflow or page errors. No live credentials were used.

## Password minimum — December 7, 2026

New passwords now require 10–128 characters in registration, recovery, and account settings. Existing sign-ins retain their previous verification behavior. All 76 engine/Worker/D1 tests pass, with exact-ten-character account flows and nine-character rejection covered. The invite-account Chromium scenario also passes with a ten-character password. Worker version `31320b50-0358-474d-80a7-dbc057f958df` is deployed and its health check passes. No schema or secret changes were needed. [GitHub verification and Pages deployment](https://github.com/danielclowers/redleaf/actions/runs/47921649875) succeeded for source commit `ab90d5910872b92f5a232fbb8f3312d76754d480`, including all four browser scenarios. A production Chromium visit confirmed the published application matches the verified build and the registration form uses a minimum of ten characters; resume, mobile layout, and page-error checks also passed.

## Invite-code accounts — December 7, 2026

Migration `0003_invite_accounts.sql` adds reserved normalized names, credentials, single-use invite/recovery codes, and bounded-attempt counters. A production preflight found zero existing case-insensitive name collisions. No settlement save JSON or role identifier is rewritten. Provision `AUTH_PEPPER` once with `npm run configure:accounts`; the script preserves any existing pepper and never prints it or writes it locally. Do not rotate it casually. New players need no OAuth setup.

Local validation passes all 76 engine/Worker/D1 tests and four Chromium scenarios. Coverage includes real invite generation and Redleaf popup registration/login, existing-admin conversion, refresh, preserved supplies through recovery, hashed credentials/codes, parallel claims, revocation/expiry, and role/suspension boundaries. See [accounts.md](accounts.md) for the password work-factor constraint, recovery operations, and legacy compatibility. The migration is applied and Worker version `12435737-eef1-4457-a768-c8b4ce43fa5d` is deployed. Production checks confirm the Redleaf portal, configured password secret, native password verification/rate limiting using a nonexistent account, access restrictions, and rejection of untrusted origins. [GitHub verification and Pages deployment](https://github.com/danielclowers/redleaf/actions/runs/47919805562) succeeded for source commit `f1bffebfaeafa0d084c3f62f7745d50aa614310a`. All 76 tests and all four browser scenarios pass in the clean CI build, including the delayed privileged response after logout.

A production Chromium visit confirmed that the published application matches the tested bundle, has the new sign-in controls, resumes through the actual cross-origin fallback, opens the Redleaf-hosted password form without a GitHub redirect, exposes invite/recovery-code entry, and fits a 390 px viewport without page errors. No real player's password or registration code was used for production checks; account creation, conversion, recovery, and progress retention are exercised with isolated local identities.

## Fellowship release — December 7, 2026

Migration `0002_fellowship.sql` adds membership, projects, contribution receipts, messages, events, presence hints, account suspension, and a frozen worker-bonus column. It enrolls existing approved players without rewriting save JSON or session fields. Deploy the migration before the new Worker and deploy the Worker before publishing the client. No OAuth configuration or new secret is required.

Local validation: 64 engine/compiled Worker/D1 tests pass, including migration preservation, contribution races/retries/rollback, reward timing, private visits, presence without lease renewal, messaging, and membership/account revocation. All three Chromium scenarios also pass, including the two-account fellowship flow, lost contribution reply recovery, read-only observer access, escaped chat, drafts, and responsive themes. Production migration applied successfully. The deployed fellowship Worker version is `6ab90253-1ca0-4893-a401-22b4c2587ede`. [GitHub verification and Pages deployment](https://github.com/danielclowers/redleaf/actions/runs/47914497720) succeeded for source commit `9e246bfd8800ab1a5600c2ef1851b988384c7e64`.

Post-deployment checks passed: API health and configured OAuth, unauthenticated fellowship/contribution rejection, production development-login rejection, exact-origin preflights, untrusted-origin rejection, and missing-cookie resume. A real Chromium visit to the published Pages URL confirmed its application code matches the tested production build (allowing only the existing SVG-logo inlining difference), loaded styles, absence of development controls, no page errors, a usable 390 px layout, and the actual cross-origin resume fallback. Production GitHub-authenticated fellowship interaction was not automated; the two-player scenarios use isolated local identities and the production Worker bundle.

## Capacity assumptions

An idle connected player generates approximately 450 heartbeat requests and 450 save-row writes per hour, or 10,800 of each over 24 hours. Manual actions add requests, batched with a 250 ms debounce and a 250 ms queue check. Each successful gameplay request reads the indexed authentication/player records, reads the player's save and current membership bonus, and conditionally updates one save row. The retry receipt is stored in that same row, so no growing per-click action log is required.

Five players connected for eight hours generate approximately 18,000 baseline gameplay requests and save writes, plus manual actions and authentication. Fellowship reads add up to 450 requests/player/hour when that view is open and visible, or 180/hour otherwise. Playing presence reuses the gameplay timestamp; visibility transitions add an occasional presence write. Observers without a live gameplay lease add up to 240 presence requests/writes per hour. Each overview reads the fellowship's roster and recent bounded message/event/contribution lists. Contributions write a durable receipt, personal save, project, activity entry, and, on completion, reward/event rows, plus index maintenance. Chat and administration also add writes. Five players playing eight hours with the fellowship open therefore generate about 36,000 baseline gameplay/overview requests, plus actions and visibility reports, before observers are counted. Ten players connected around the clock would already generate 108,000 baseline requests/writes daily. Other applications in the account also consume applicable shared limits. Review actual account metrics as play grows.

As checked on December 5, 2026, the [Workers Free plan](https://developers.cloudflare.com/workers/platform/pricing/) includes 100,000 requests/day and 10 ms CPU/invocation; [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/) includes 5 million rows read/day, 100,000 rows written/day, and 5 GB total storage. Index maintenance and authentication add usage. These are planning figures, not a guarantee that this account's usage is free. No paid plan or billing setting was changed. Free-tier exhaustion can temporarily interrupt saves; the client preserves its last confirmed snapshot and reports the interruption.

## Release procedure

1. Run `npm run check` and browser tests against disposable local data.
2. Review new schema/save migrations and export existing production data before an incompatible change.
3. Apply remote migrations, then deploy a backend compatible with the currently published frontend.
4. Confirm `/health`, allowed CORS origin, and unauthenticated rejection. Never enable development auth in production.
5. Push the verified frontend to `main` and follow the GitHub Pages workflow to completion.
6. Visit the actual Pages URL, sign in with an approved Redleaf account, gather resources, and verify persistence after refresh/sign-in. Verify rejection of unapproved identities, session takeover, and no long-gap catch-up using disposable accounts/data where possible.
7. Record any check requiring an account-owner interaction separately from automated tests.

To roll back a frontend-only regression, deploy the previous known-good commit through the Pages workflow. Backend rollback must remain compatible with the current schema; do not blindly reverse migrations or clear player saves.
