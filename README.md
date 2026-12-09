# Redleaf

A compact, browser-based incremental settlement game. Forage, build workshops, welcome settlers, assign workers, and write a settlement charter. The interface uses original content and code, with [Trimps](https://github.com/Trimps/Trimps.github.io) as a functional gameplay reference.

- Game: <https://danielclowers.github.io/redleaf/>
- Repository: <https://github.com/danielclowers/redleaf>
- API health: <https://redleaf-api.guild-api.workers.dev/health>
- Deployment and verification status: [docs/deployment.md](docs/deployment.md).

Players register with a one-use invite code and choose their own name and password; no GitHub account is needed. The frontend and repository are public; the backend protects account access and individual saves. The Fellowship adds online status, settlement visits, shared construction projects and bonuses, messages, and history. The charter opens Chapter Two: peaceful exploration, crafting, research, restorations, and local deliveries. Personal chapters remain solo-accessible; optional Fellowship facilities support shared work.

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

The unit/integration suite runs the pure engine and the compiled production Worker against disposable Miniflare D1 storage. OAuth provider responses are mocked in integration tests; no live accounts are created. Browser tests start their own Vite/Worker servers on ports 5174/8788 and exercise the real interface with development identities and invite-code accounts. Their separate `.wrangler/e2e/` database is recreated for each run; personal local development saves and production saves are never used for tests.

Browser test artifacts and failure traces are written to ignored `test-results/`. CI installs Chromium and Linux browser dependencies automatically. The local Worker and tests need permission to bind loopback ports.

## Accounts and invitations

Open **Fellowship → Manage invitations and membership → Generate invite code**. Send the code privately with the game URL. The recipient selects **Use an invite code** and chooses an unused name and password. Codes are single-use, expire in seven days, and can be revoked.

Existing players should open **Account** while signed in to add a password to their current settlement. This preserves progress and administrator access. Afterward, sign in directly to Redleaf. The popup retains an optional legacy GitHub sign-in link for proving ownership of an existing settlement when its old session has expired.

The administrator can issue a one-use, 24-hour recovery code beside a player, or remove, suspend, and restore membership. Recovery changes credentials without resetting progress or bypassing suspension. Cloudflare operators can generate a normal code with `npm run invite` or recover the administrator with `npm run invite -- --recover-admin` in their own terminal.

For a new deployment, run `npm run configure:accounts` to provision the server-only password pepper. It generates the value without printing it or writing it locally and preserves an existing secret. No additional user-provided credential or OAuth app is needed for password accounts. See [account security and operations](docs/accounts.md) before rotating secrets.

The initial administrator remains the existing immutable player associated with provider ID `119876664`, configured in `wrangler.jsonc`. Chosen names never grant privileges. Existing legacy OAuth settings are retained for compatibility; `npm run configure:github` is optional for legacy account recovery and unnecessary for new players.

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
- [Chapter Two rules and design](docs/chapter-two-design.md)
- [Architecture and transaction protocol](docs/architecture.md)
- [Balancing and playtest notes](docs/balancing.md)
- [Accounts, invite codes, and recovery](docs/accounts.md)
- [Fellowship multiplayer and contribution safety](docs/multiplayer.md)
- [Roadmap](docs/roadmap.md)
- [Changelog](CHANGELOG.md)
- [Accepted project brief](redleaf-project-prompt.txt)

### Personal work

Choose a resource once to start gathering at 2/s. Click the active task to stop, or another resource to switch. Settlers work independently. Resources, selected work, purchases, and progress remain server-authoritative; the browser never submits elapsed time or resource totals. Existing saves load with no personal task selected and retain their progress.
