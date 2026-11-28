// JavaScript per route group, as the browser downloads it on a cold load (docs/qa/performance.md).
// Turbopack's build output has no per-route sizes, so this measures the real thing.
// Against staging (a production build), signed in with the sessions `E2E_BASE=<staging URL> npm run e2e`
// saved in e2e/.auth: node scripts/bundle-sizes.mjs <staging URL>
// Prints, per route: JS requests, compressed bytes over the wire, uncompressed bytes, and how much of it is zod.
// "On demand" chunks (dialogs, charts) load later and are counted only if the page asks for them during load.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:3100';
const saved = (who) => JSON.parse(readFileSync(`e2e/.auth/${who}.json`, 'utf8')).cookies;
const COOKIES = { public: [], admin: saved('admin'), staff: saved('staff'), device: saved('device') };
const ROUTES = [
  ['auth', '/login', 'public'],
  ['admin', '/admin', 'admin'],
  ['admin', '/admin/inventory', 'admin'],
  ['admin', '/admin/inventory/new', 'admin'],
  ['admin', '/admin/bookings', 'admin'],
  ['admin', '/admin/reports', 'admin'],
  ['admin', '/admin/settings', 'admin'],
  ['pos', '/pos', 'staff'],
  ['pos', '/pos/bookings', 'staff'],
  ['kiosk', '/kiosk', 'device'],
  ['kiosk', '/kiosk/catalogue', 'device'],
];

/* Chunk fingerprints (production chunks carry no module paths). */
const isZod = (text) => text.includes('ZodError');

const browser = await chromium.launch();
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`${'group'.padEnd(6)} ${'route'.padEnd(22)} ${'JS files'.padStart(8)} ${'gzip'.padStart(9)} ${'raw'.padStart(9)} ${'zod gz'.padStart(8)} ${'app gz'.padStart(8)}`);
for (const [group, path, who] of ROUTES) {
  const context = await browser.newContext();
  await context.addCookies(COOKIES[who]);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  const js = new Map();
  cdp.on('Network.responseReceived', (e) => {
    if (e.type === 'Script' || /\.js(\?|$)/.test(e.response.url)) js.set(e.requestId, { url: e.response.url, wire: 0, raw: 0 });
  });
  cdp.on('Network.dataReceived', (e) => {
    const r = js.get(e.requestId);
    if (r) r.raw += e.dataLength;
  });
  cdp.on('Network.loadingFinished', (e) => {
    const r = js.get(e.requestId);
    if (r) r.wire = e.encodedDataLength;
  });
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  const files = [...js.values()].filter((r) => r.url.includes('/_next/'));
  for (const f of files) {
    const text = await (await fetch(f.url)).text();
    f.kind = isZod(text) ? 'zod' : 'app';
  }
  const sum = (list, key) => list.reduce((n, r) => n + r[key], 0);
  const wire = sum(files, 'wire');
  const of = (kind) => sum(files.filter((f) => f.kind === kind), 'wire');
  console.log(
    `${group.padEnd(6)} ${path.padEnd(22)} ${String(files.length).padStart(8)} ${kb(wire).padStart(9)} ${kb(sum(files, 'raw')).padStart(9)} ${kb(of('zod')).padStart(8)} ${kb(of('app')).padStart(8)}`
  );
  await context.close();
}
await browser.close();
