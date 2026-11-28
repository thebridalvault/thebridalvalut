import { defineConfig, devices } from '@playwright/test';

/*
 * Playwright against the real backend (go-live, D-371). Always start it through the runner:
 *   npm run e2e     setup → seed → sign-ins → core flows (e2e/flows)
 *   npm run audit   setup → seed → sign-ins → release checks: axe, screen states, motion, responsive (e2e/audit)
 *   npm run perf    dropped-frame profile of the kiosk catalogue and POS cart (e2e/perf)
 * scripts/e2e/run.ts starts a throwaway replica set and fresh secrets; webServer runs `next dev` on
 * E2E_PORT (3100) with them. E2E_BASE=https://staging… runs the same suite against a deployed,
 * already seeded staging build instead (no bootstrap, no seed).
 * The projects share one database, so they run in this order: bootstrap → seed → auth → the rest.
 */
const PORT = Number(process.env.E2E_PORT ?? 3100);
const BASE = process.env.E2E_BASE ?? `http://localhost:${PORT}`;
const staging = Boolean(process.env.E2E_BASE);

if (!process.env.E2E_RUNNER) throw new Error('Run Playwright through the runner: npm run e2e | npm run audit | npm run perf (scripts/e2e/run.ts).');

const afterAuth = { dependencies: ['auth'] };

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  // One database for the run; the dev server compiles pages on first use.
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  outputDir: 'e2e/.results',
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e/.report' }]],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: BASE,
    viewport: { width: 1366, height: 900 },
    navigationTimeout: 60_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    ...(staging
      ? []
      : [
          { name: 'bootstrap', testMatch: 'live/00-setup.spec.ts' },
          { name: 'seed', testMatch: 'live/01-seed.setup.ts', dependencies: ['bootstrap'] },
        ]),
    { name: 'auth', testMatch: 'live/02-auth.setup.ts', dependencies: staging ? [] : ['seed'] },
    { name: 'flows', testMatch: 'flows/**/*.spec.ts', ...afterAuth },
    { name: 'audit', testMatch: 'audit/**/*.spec.ts', ...afterAuth },
    // Frame profiling is machine-dependent: only with PERF=1 (npm run perf), one worker.
    ...(process.env.PERF ? [{ name: 'perf', testMatch: 'perf/**/*.spec.ts', fullyParallel: false, ...afterAuth }] : []),
  ],
  webServer: staging
    ? undefined
    : // Own build folder (NEXT_DIST_DIR=.next/e2e, set by the runner): a running `npm run dev` keeps working.
      // Never reuse a server: it wouldn't be talking to this run's database.
      { command: `npx next dev -p ${PORT}`, url: `${BASE}/api/health`, timeout: 240_000, reuseExistingServer: false },
});
