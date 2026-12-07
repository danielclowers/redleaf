import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

// Keep the pepper outside the database and repository. Reruns never rotate it:
// losing or replacing this value requires resetting passwords, not game saves.
const cli = 'node_modules/wrangler/bin/wrangler.js';
const env = { ...process.env, WRANGLER_WRITE_LOGS: 'false', WRANGLER_LOG_SANITIZE: 'true', WRANGLER_SEND_METRICS: 'false' };
const listed = spawnSync(process.execPath, [cli, 'secret', 'list', '--env='], { encoding: 'utf8', env });
if (listed.status !== 0) { console.error('Could not check Cloudflare secret names. Run wrangler login if needed.'); process.exit(1); }
let secrets;
try { secrets = JSON.parse(listed.stdout.slice(listed.stdout.indexOf('['))); }
catch { console.error('Could not verify the existing secret names. Nothing was changed.'); process.exit(1); }
if (!Array.isArray(secrets)) { console.error('Unexpected secret list. Nothing was changed.'); process.exit(1); }
if (secrets.some(secret => secret.name === 'AUTH_PEPPER')) { console.log('Account password protection is already configured; the existing secret was preserved.'); process.exit(0); }
const result = spawnSync(process.execPath, [cli, 'secret', 'bulk', '--env='], {
  input: JSON.stringify({ AUTH_PEPPER: randomBytes(32).toString('hex') }), stdio: ['pipe', 'inherit', 'inherit'], env,
});
if (result.status !== 0) process.exit(result.status ?? 1);
console.log('Account password protection configured. No secret value was printed or saved locally.');
