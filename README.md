# Redleaf

A compact, browser-based incremental settlement game. Forage, build workshops, welcome settlers, assign workers, and write a settlement charter. The interface uses original content and code, with [Trimps](https://github.com/Trimps/Trimps.github.io) as a functional gameplay reference.

- Game: <https://danielclowers.github.io/redleaf/>
- Repository: <https://github.com/danielclowers/redleaf>
- API health: <https://redleaf-api.guild-api.workers.dev/health>
- Deployment and verification status: [docs/deployment.md](docs/deployment.md).

Gameplay requires an invited GitHub account. The frontend and repository are public; the backend protects account access and individual saves. The Fellowship adds online status, settlement visits, shared construction projects and bonuses, messages, and history. Combat and Legacies are later chapters.

## Local development

Requires Node.js 24 and npm. No Docker is needed. From a checkout:

```sh
nvm use
npm ci
npm run db:local
npm run dev:api
```

In another terminal, run `nvm use` and `npm run dev`. Open <http://127.0.0.1:5173/redleaf/> and choose **Enter local settlement**. This identity is available only with the development binding and a loopback request/frontend. It is unavailable on the public Worker. The local D1 database lives under ignored `.wrangler/` state and is separate from production. Local play persists between restarts.

Use the exact `127.0.0.1` frontend URL; CORS intentionally allows one configured origin. `VITE_API_URL` can override the API address. The default production API is recorded in `src/client/connection.ts`. Only public configuration belongs in `VITE_` variables.

## Checks

```sh
npm run check
npx playwright install chromium
npm run test:e2e
```

The unit/integration suite runs the pure engine and the compiled production Worker against disposable Miniflare D1 storage. OAuth provider responses are mocked in integration tests; no live accounts are created. Browser tests start their own Vite/Worker servers on ports 5174/8788 and exercise the real interface with the development identity. Their separate `.wrangler/e2e/` database is recreated for each run; personal local development saves and production saves are never used for tests.

Browser test artifacts and failure traces are written to ignored `test-results/`. CI installs Chromium and Linux browser dependencies automatically. The local Worker and tests need permission to bind loopback ports.

## Authentication setup

The first administrator is GitHub user ID `119876664` (`danielclowers`), configured server-side in `wrangler.jsonc`.

1. Register a [GitHub OAuth application](https://github.com/settings/applications/new) named Redleaf.
2. Set homepage URL to `https://danielclowers.github.io/redleaf/`.
3. Set callback URL to `https://redleaf-api.guild-api.workers.dev/auth/callback`.
4. Copy the **Client ID** from the OAuth application's settings page and use **Generate a new client secret** to obtain its matching secret. Run `npm run configure:github` in your own interactive terminal. The script prompts for those two values and sends them directly to Cloudflare secret storage with disk logging disabled. The secret input is hidden. Do not paste credentials into chat or commit them.
5. Check the API health endpoint reports `authenticationConfigured: true`, then sign in from the game.

The app requests GitHub identity with no repository scope. It verifies state and PKCE. Sessions use a Secure, HttpOnly cookie on the Worker origin and an in-memory bearer token in the frontend. Refreshing automatically resumes when the browser permits the cross-site cookie. Otherwise, choose Resume settlement to reopen the top-level popup; an existing Worker session can resume without another GitHub authorization. A nonsecret tab identifier and returning-player hint in sessionStorage preserve same-tab recovery. Credentials and game progress are never stored in localStorage or sessionStorage. Sign-out revokes the current authentication token and pauses this tab's active gameplay session.

Invite another GitHub account before its first sign-in:

```sh
npm run invite -- github-username
```

Use `--local` to modify only the development invitation table. Production invitations require Cloudflare CLI authentication. Invitations are case-insensitive and become bound to an immutable GitHub identity when claimed. Re-running the command does not reissue an already claimed invitation. The administrator can also invite accounts and remove, suspend, or restore members in the Fellowship management panel. Removing an invitation alone does not revoke a registered account.

## Deployment

The initial GitHub repository, Worker, and database are provisioned. The public D1 identifier and binding live in `wrangler.jsonc`; credentials do not. Use `npx wrangler login` if the local Cloudflare login expires.

Deploy backend/schema changes explicitly:

```sh
npm run check
npm run db:remote
npm run deploy:api
```

Deploy compatible API/schema changes before the frontend. Migrations are tracked by D1; write new migrations instead of editing ones already applied. Export production data before incompatible migrations and supply an explicit save migration before incrementing the save schema version. Never replace an unsupported save with a fresh one.

Pushing `main` runs `.github/workflows/pages.yml`: type checks, unit/Worker tests, production build, Chromium checks, and then GitHub Pages deployment. Pull requests run validation without publishing. GitHub's Pages environment must allow the `main` branch, and the repository's Pages source must be GitHub Actions. Cloudflare deployment remains explicit, so the GitHub workflow needs no Cloudflare credentials.

For another installation, create a new D1 database, update its binding and the bootstrap administrator, configure `FRONTEND_URL`, set OAuth secrets/callbacks, update the production API URL, and adjust Vite's `/redleaf/` base to the repository path. A public frontend does not provide private backend access by itself.

## Design and operations

Only one active tab/device can progress a settlement. A second session requires explicit takeover. Heartbeats normally run every 8 seconds; an accepted request grants at most 20 seconds of connected progression. A longer absence earns nothing beyond the existing grace interval. There is no continuously running server loop, WebSocket, or localStorage progression save.

- [Game design](docs/game-design.md)
- [Architecture and transaction protocol](docs/architecture.md)
- [Balancing and playtest notes](docs/balancing.md)
- [Fellowship multiplayer and contribution safety](docs/multiplayer.md)
- [Roadmap](docs/roadmap.md)
- [Changelog](CHANGELOG.md)
- [Accepted project brief](redleaf-project-prompt.txt)

### Personal work

Choose a resource once to start gathering at 2/s. Click the active task to stop, or another resource to switch. Settlers work independently. Resources, selected work, purchases, and progress remain server-authoritative; the browser never submits elapsed time or resource totals. Existing saves load with no personal task selected and retain their progress.
