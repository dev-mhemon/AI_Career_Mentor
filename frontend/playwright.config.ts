import { defineConfig } from '@playwright/test';

const HARNESS_PORT = Number(process.env.E2E_HARNESS_PORT ?? 4199);
const APP_PORT = Number(process.env.E2E_APP_PORT ?? 3209);
const BASE_URL = `http://127.0.0.1:${APP_PORT}`;
const HARNESS_URL = `http://127.0.0.1:${HARNESS_PORT}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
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
  webServer: [
    {
      command: `node e2e/support/e2e-harness-server.mjs`,
      url: `${HARNESS_URL}/__e2e/health`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        ...process.env,
        E2E_HARNESS_PORT: String(HARNESS_PORT),
      },
    },
    {
      command: `npx next dev --hostname 127.0.0.1 --port ${APP_PORT}`,
      url: `${BASE_URL}/login`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...process.env,
        NEXT_DIST_DIR: '.next-e2e',
        NEXT_PUBLIC_API_URL: `${HARNESS_URL}/api/v1`,
        NEXT_PUBLIC_SUPABASE_URL: HARNESS_URL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'e2e-local-anon-key-not-secret',
      },
    },
  ],
});
