import { defineConfig } from '@playwright/test';

const LIVE_APP_URL = process.env.LIVE_APP_URL || 'http://127.0.0.1:3219';

/**
 * Dedicated Playwright configuration for R37-028 live-stack browser smoke testing.
 *
 * Connects to an already-running real local Next.js production server (`next start`),
 * real local NestJS backend (`node dist/main.js`), and real disposable PostgreSQL 17
 * database. Never launches `e2e-harness-server.mjs`.
 */
export default defineConfig({
  testDir: './e2e-live',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [['list']],
  use: {
    baseURL: LIVE_APP_URL,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        channel: process.env.PW_CHANNEL || 'chrome',
      },
    },
    {
      name: 'firefox',
      use: {
        browserName: 'firefox',
      },
    },
    {
      name: 'webkit',
      use: {
        browserName: 'webkit',
      },
    },
  ],
});
