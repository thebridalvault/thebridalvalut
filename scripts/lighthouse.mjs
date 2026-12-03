// Lighthouse on the admin dashboard and the kiosk catalogue (docs/qa/performance.md, target 90+).
// Against staging (a production build): first sign in once with `E2E_BASE=<staging URL> npm run e2e`
// (it saves the sessions in e2e/.auth), then node scripts/lighthouse.mjs <staging URL>.
// Uses Playwright's Chromium. Reports go to e2e/.reports/lighthouse-*.json.
// Against the local production build (npm run perf:stack): AUTH_DIR=.data/perf/auth node scripts/lighthouse.mjs https://localhost:3443
// Admin: desktop preset. Kiosk: a 1024×768 tablet with Lighthouse's mobile throttling (4× CPU, slow 4G),
// stricter than store Wi-Fi on purpose.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:3100';
const OUT = 'e2e/.reports';
const PORT = 9333;
mkdirSync(OUT, { recursive: true });

/*
 * The real sessions the Playwright `auth` project saved (e2e/.auth/*.json): Playwright opens Chromium
 * with those cookies and a debugging port, and Lighthouse attaches to that browser (--port).
 */
const AUTH_DIR = process.env.AUTH_DIR ?? 'e2e/.auth';
const saved = (who) => JSON.parse(readFileSync(`${AUTH_DIR}/${who}.json`, 'utf8')).cookies;
const ADMIN = saved('admin');
const DEVICE = saved('device');

/* Async on purpose: Playwright must keep serving the browser while Lighthouse drives it. */
const run = (cmd, args) =>
  new Promise((resolve, reject) => spawn(cmd, args, { stdio: 'inherit' }).on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited with ${code}`)))));

const TABLET = ['--form-factor=mobile', '--screenEmulation.mobile', '--screenEmulation.width=1024', '--screenEmulation.height=768', '--screenEmulation.deviceScaleFactor=2'];

const runs = [
  { name: 'admin-dashboard', path: '/admin', cookie: ADMIN, args: ['--preset=desktop'] },
  { name: 'admin-inventory', path: '/admin/inventory', cookie: ADMIN, args: ['--preset=desktop'] },
  // The dashboard on Lighthouse's default mobile model too (a phone on slow 4G, 4× CPU).
  { name: 'admin-dashboard-mobile', path: '/admin', cookie: ADMIN, args: [] },
  // The kiosk three ways: Lighthouse's default mobile model (simulated slow 4G, 4× CPU), the same
  // profile applied for real (devtools throttling), and a tablet on store Wi-Fi.
  { name: 'kiosk-catalogue', path: '/kiosk/catalogue', cookie: DEVICE, args: [...TABLET] },
  { name: 'kiosk-catalogue-devtools', path: '/kiosk/catalogue', cookie: DEVICE, args: [...TABLET, '--throttling-method=devtools'] },
  { name: 'kiosk-catalogue-wifi', path: '/kiosk/catalogue', cookie: DEVICE, args: [...TABLET, '--throttling.rttMs=40', '--throttling.throughputKbps=10240', '--throttling.cpuSlowdownMultiplier=4'] },
];

for (const r of runs) {
  const profile = mkdtempSync(join(tmpdir(), 'tbv-lh-'));
  const context = await chromium.launchPersistentContext(profile, { headless: true, args: [`--remote-debugging-port=${PORT}`, ...(BASE.startsWith('https://localhost') ? ['--ignore-certificate-errors'] : [])] });
  await context.addCookies(r.cookie);
  const file = join(OUT, `lighthouse-${r.name}.json`);
  try {
    await run('npx', ['-y', 'lighthouse@13.6.0', `${BASE}${r.path}`, `--port=${PORT}`, '--only-categories=performance,accessibility,best-practices', '--output=json', `--output-path=${file}`, '--quiet', ...r.args]);
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
  const lhr = JSON.parse(readFileSync(file, 'utf8'));
  const score = (c) => Math.round((lhr.categories[c]?.score ?? 0) * 100);
  const m = (id) => lhr.audits[id]?.displayValue ?? '—';
  const lcpNode = lhr.audits['lcp-breakdown-insight']?.details?.items?.find((i) => i.type === 'node')?.nodeLabel ?? '';
  console.log(
    `${r.name.padEnd(26)} performance ${score('performance')}  accessibility ${score('accessibility')}  best practices ${score('best-practices')}  | FCP ${m('first-contentful-paint')}  LCP ${m('largest-contentful-paint')}  TBT ${m('total-blocking-time')}  CLS ${m('cumulative-layout-shift')}  | LCP element: ${lcpNode.slice(0, 60)}`
  );
}
