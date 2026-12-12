import { defineConfig } from '@playwright/test'

export default defineConfig({
  testMatch: '**/*.browser.ts',
  outputDir: '../../test-results',
  // The local server has one user. Each test resets that user's preferences.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: true,
  retries: 0,
  use: {
    testIdAttribute: 'data-test-id',
    viewport: { width: 1550, height: 1010 },
    locale: 'en-US',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 10_000,
  },
  webServer: {
    command: 'node server.mjs',
    wait: { stdout: /Design ready at (?<design_test_url>http:\/\/127\.0\.0\.1:\d+\/)/ },
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 90_000,
  },
})
