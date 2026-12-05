import { rmSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';

// This directory belongs exclusively to disposable browser-test data.
const persistence = '.wrangler/e2e';
rmSync(persistence, { recursive: true, force: true });
const cli = 'node_modules/wrangler/bin/wrangler.js';
const env = { ...process.env, WRANGLER_LOG_PATH: '.wrangler/logs', WRANGLER_SEND_METRICS: 'false' };
const migration = spawnSync(process.execPath, [cli, 'd1', 'migrations', 'apply', 'redleaf', '--local', '--env', 'development', '--persist-to', persistence], { stdio: 'inherit', env });
if (migration.status !== 0) process.exit(migration.status ?? 1);
const worker = spawn(process.execPath, [cli, 'dev', '--env', 'development', '--port', '8788', '--inspector-port', '0', '--persist-to', persistence, '--var', 'FRONTEND_URL:http://127.0.0.1:5174/redleaf/'], { stdio: 'inherit', env });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => worker.kill(signal));
worker.on('exit', code => { process.exitCode = code ?? 0; });
