import { defineConfig, devices } from '@playwright/test';

// Keep local test traffic direct, including behind a corporate proxy.
process.env.NO_PROXY = [process.env.NO_PROXY, '127.0.0.1', 'localhost'].filter(Boolean).join(',');
process.env.no_proxy = [process.env.no_proxy, '127.0.0.1', 'localhost'].filter(Boolean).join(',');

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 90000,
  expect: { timeout: 15000 },
  use: { baseURL: 'http://127.0.0.1:5174/redleaf/', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } } }],
  webServer: [
    { command: 'node scripts/e2e-server.mjs', wait: { stdout: /Ready on http:\/\/(?:localhost|127\.0\.0\.1):8788/ }, timeout: 120000 },
    { command: 'npm run dev -- --port 5174 --bypass-lock', wait: { stdout: /Local:.*http:\/\/127\.0\.0\.1:5174/ }, env: { VITE_API_URL: 'http://127.0.0.1:8788' }, timeout: 120000 },
  ],
});
