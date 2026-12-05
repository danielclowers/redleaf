import { spawnSync } from 'node:child_process';

const login = process.argv[2]?.toLowerCase();
if (!login || !/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(login)) {
  console.error('Usage: npm run invite -- github-username [--local]');
  process.exit(1);
}
const local = process.argv.includes('--local');
const sql = `INSERT OR IGNORE INTO invitations (github_login, created_at) VALUES ('${login}', ${Date.now()})`;
const args = ['wrangler', 'd1', 'execute', 'redleaf', local ? '--local' : '--remote', '--command', sql];
if (local) args.push('--env', 'development');
const result = spawnSync('npx', args, { stdio: 'inherit', shell: false });
process.exit(result.status ?? 1);
