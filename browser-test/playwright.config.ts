import { defineConfig } from '@playwright/test';

export default defineConfig({
  // Another name than those Vitest looks for: `pnpm test` runs without a browser and without a build.
  testMatch: '*.browser.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // Never tried again: a test that passes at the second try has found something too.
  retries: 0,
  reporter: 'list',
  // Each test starts a terminal of its own, which takes a while on a busy computer.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    viewport: { width: 1920, height: 1080 },
    // The page shows local time: here always 5 h after UTC, see `clock` in the tests.
    timezoneId: 'Asia/Karachi',
    trace: 'retain-on-failure',
  },
});
