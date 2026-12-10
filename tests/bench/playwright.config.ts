import { defineConfig } from '@playwright/test';

// Isolated benchmark project: never part of the regular E2E suite.
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.bench.ts',
  timeout: 900000,
  expect: { timeout: 120000 },
  workers: 1,
  reporter: [['list']],
  use: { trace: 'off', screenshot: 'off', video: 'off' },
});
