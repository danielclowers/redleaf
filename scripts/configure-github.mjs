import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { spawnSync } from 'node:child_process';

if (!process.stdin.isTTY) {
  console.error('Run this command in your own interactive terminal. Do not paste credentials into chat.');
  process.exit(1);
}
let hidden = false;
const output = new Writable({ write(chunk, _encoding, callback) { if (!hidden) process.stdout.write(chunk); callback(); } });
const reader = createInterface({ input: process.stdin, output, terminal: true });
console.log('Configure Redleaf’s GitHub OAuth application. Values go directly to Cloudflare secrets; no local credential file is created.');
const clientId = (await reader.question('GitHub OAuth client ID: ')).trim();
process.stdout.write('GitHub OAuth client secret (hidden): ');
hidden = true;
const clientSecret = (await reader.question('')).trim();
hidden = false;
process.stdout.write('\n');
reader.close();
if (!/^[a-zA-Z0-9_.-]{10,100}$/.test(clientId) || !/^[a-zA-Z0-9_]{20,200}$/.test(clientSecret)) {
  console.error('The entered values do not look like a GitHub OAuth client ID and secret. Nothing was stored.');
  process.exit(1);
}
const result = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'secret', 'bulk', '--env='], {
  input: JSON.stringify({ GITHUB_CLIENT_ID: clientId, GITHUB_CLIENT_SECRET: clientSecret }),
  stdio: ['pipe', 'inherit', 'inherit'],
  env: { ...process.env, WRANGLER_WRITE_LOGS: 'false', WRANGLER_LOG_SANITIZE: 'true', WRANGLER_SEND_METRICS: 'false' },
});
process.exit(result.status ?? 1);
