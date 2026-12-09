import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { defineConfig, devices } from '@playwright/test';

/**
 * Acceptance tests: the production web build + the built API + the TEST database.
 * Run from the repo root with `npm run test:e2e` (builds first).
 */
loadEnv({ path: path.resolve(__dirname, '../../.env'), quiet: true });
const { TEST_DATABASE_URL, TEST_APP_DATABASE_URL } = process.env;
if (!TEST_DATABASE_URL || !TEST_APP_DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL and TEST_APP_DATABASE_URL are required (.env.example).');
}
for (const url of [TEST_DATABASE_URL, TEST_APP_DATABASE_URL]) {
  if (!/_test(\?|$)/.test(url)) throw new Error('E2E tests only run against a *_test database.');
}

export const WEB = 'http://localhost:3100';
export const API = 'http://localhost:4100/api/v1';

export default defineConfig({
  testDir: './e2e',
  // One restaurant goes through its whole day; steps depend on each other.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  globalSetup: './e2e/global-setup.ts',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: WEB,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    trace: 'retain-on-failure',
    actionTimeout: 10_000,
  },
  webServer: [
    {
      command: 'node dist/main.js',
      cwd: path.resolve(__dirname, '../api'),
      url: `${API}/health`,
      reuseExistingServer: false,
      env: {
        ...(process.env as Record<string, string>),
        NODE_ENV: 'development',
        API_PORT: '4100',
        DATABASE_URL: TEST_APP_DATABASE_URL,
        CORS_ORIGINS: WEB,
        APP_PUBLIC_URL: WEB,
        COOKIE_SECURE: 'false',
        REDIS_URL: '',
        RATE_LIMIT_GLOBAL_PER_MINUTE: '5000',
        LOG_LEVEL: 'error',
      },
    },
    {
      command: 'npx next start --port 3100',
      cwd: __dirname,
      url: `${WEB}/login`,
      reuseExistingServer: false,
      env: {
        ...(process.env as Record<string, string>),
        NODE_ENV: 'production',
        NEXT_PUBLIC_API_URL: API,
      },
    },
  ],
});
