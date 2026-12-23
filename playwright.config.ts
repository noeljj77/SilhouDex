import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests run against the production build (served by `vite preview`), so they see the real
 * Content-Security-Policy and the real bundles. CI installs Chromium; locally, point them at a
 * browser you already have, for example `E2E_CHANNEL=msedge npm run test:e2e`.
 *
 * PokéAPI is stood in for by e2e/fakeApi.ts, so an outside service having a bad day cannot fail a
 * build. `E2E_LIVE=1` uses the real one; a weekly workflow does that to catch changes in it.
 */
const channel = process.env.E2E_CHANNEL || undefined;
// Not Vite's default 4173: another project's preview server there would be tested by mistake.
const port = 4317;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // One retry keeps a trace of a failure; a test that needed it is reported as flaky.
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 4 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${port}/`,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel } }],
  webServer: {
    command: `npm run build && npm run preview -- --port ${port} --strictPort`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
