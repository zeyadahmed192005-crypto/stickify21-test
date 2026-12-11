import {defineConfig} from '@playwright/test';

export default defineConfig({
  testDir:'tests',
  testMatch:'storefront-audit.browser.js',
  reporter:'list',
  workers:2,
  use:{baseURL:'http://127.0.0.1:42831',channel:'msedge'},
  webServer:{command:'python scripts/serve-built.py site-build 42831',url:'http://127.0.0.1:42831',reuseExistingServer:true},
});
