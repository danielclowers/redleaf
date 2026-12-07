import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const local = args.includes('--local');
const recoverAdmin = args.includes('--recover-admin');
const targetIndex = args.indexOf('--recover-player');
const target = targetIndex < 0 ? null : args[targetIndex + 1];
const allowed = args.filter((arg, i) => !['--local', '--recover-admin', '--recover-player'].includes(arg) && !(targetIndex >= 0 && i === targetIndex + 1));
if (allowed.length || (targetIndex >= 0 && (!target || !/^[a-f0-9-]{36}$/.test(target))) || (recoverAdmin && target)) {
  console.error('Usage: npm run invite -- [--local] [--recover-admin | --recover-player PLAYER_UUID]'); process.exit(1);
}
const githubId = readFileSync('wrangler.jsonc', 'utf8').match(/"ADMIN_GITHUB_ID"\s*:\s*"(\d+)"/)?.[1];
if (!githubId) { console.error('Could not read the configured administrator ID. Nothing changed.'); process.exit(1); }
const recovery = recoverAdmin || Boolean(target);
const raw = randomBytes(16).toString('hex');
const digest = createHash('sha256').update(raw).digest('hex');
const now = Date.now(), expiresAt = now + (recovery ? 86400000 : 7 * 86400000);
const targetSql = recoverAdmin ? 'id' : target ? `'${target}'` : 'NULL';
const targetCheck = target ? ` AND EXISTS (SELECT 1 FROM players WHERE id = '${target}' AND disabled_at IS NULL)` : '';
const sql = `INSERT INTO access_codes(code_hash, created_by, target_id, created_at, expires_at) SELECT '${digest}', id, ${targetSql}, ${now}, ${expiresAt} FROM players WHERE github_id = '${githubId}' AND disabled_at IS NULL${targetCheck}`;
const cli = ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'redleaf', local ? '--local' : '--remote', '--json', '--command', sql];
if (local) cli.push('--env', 'development');
const result = spawnSync(process.execPath, cli, { encoding: 'utf8', env: { ...process.env, WRANGLER_WRITE_LOGS: 'false', WRANGLER_SEND_METRICS: 'false' } });
if (result.status !== 0) { console.error('Could not create the code. Check Cloudflare authentication, migrations, and the target account.'); process.exit(result.status ?? 1); }
let results;
try { results = JSON.parse(result.stdout); } catch { console.error('Could not verify code creation. Check unused codes in the admin panel.'); process.exit(1); }
if (!results.some(row => row.meta?.changes === 1)) { console.error('No code created. The administrator and any recovery target must exist and be unsuspended.'); process.exit(1); }
console.log(`${recovery ? 'Recovery' : 'Invite'} code (share privately; single use): RL-${raw.match(/.{4}/g).join('-').toUpperCase()}`);
console.log(`Expires ${new Date(expiresAt).toISOString()}. Use it with “Use an invite code” on Redleaf. No GitHub account is required.`);
