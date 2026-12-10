// @ts-check
import { defineConfig } from '@playwright/test';

const port = Number(process.env.STICKIFY_TEST_PORT || 42006);
if (!Number.isInteger(port) || port<1024 || port>65535) throw new Error('Invalid local test port');
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  timeout: 60000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
    channel: 'msedge',
    launchOptions: {args:['--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND']}
  },
  webServer: {
    command: `python scripts/server.py ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 15000
  }
});
