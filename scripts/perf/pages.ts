/*
 * npm run perf:pages [-- --runs=5] [-- --label=baseline] [-- --only=/admin]
 *
 * Cold page loads against `npm run perf:stack` (a production build; docs/performance/README.md).
 * Each run is a fresh browser context (empty cache) with the saved cookies, on a "normal
 * connection": 40 ms round trip, 10 Mbit/s down, 5 up, no CPU slow-down. Per page, the median of:
 *   TTFB, first paint (FCP), when the last skeleton left the screen ("content"), how long a skeleton
 *   was on screen, LCP, JavaScript downloaded (compressed), requests, API calls and the slowest
 *   one (with its Server-Timing), and database commands the server ran for the page (perf.db lines
 *   in .data/perf/server.log while the page loaded).
 * Writes .data/perf/<label>.json and prints a Markdown table.
 */
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { chromium, type Browser } from '@playwright/test';

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const RUNS = Number(arg('runs') ?? 5);
const LABEL = arg('label') ?? 'run';
const ONLY = arg('only');
const DIR = '.data/perf';
const stack = JSON.parse(readFileSync(`${DIR}/stack.json`, 'utf8')) as { origin: string; dbLatencyMs: number; mode: string };
const ORIGIN = stack.origin;
const cookies = (who: string) => (who === 'public' ? [] : (JSON.parse(readFileSync(`${DIR}/auth/${who}.json`, 'utf8')).cookies as never[]));

const P = '6603b0000000000000000001';
const C = '6604b0000000000000000001';
const PAGES: { name: string; path: string; who: string }[] = [
  { name: 'Login', path: '/login', who: 'public' },
  { name: 'Admin dashboard', path: '/admin', who: 'admin' },
  { name: 'Inventory', path: '/admin/inventory', who: 'admin' },
  { name: 'Product detail', path: `/admin/inventory/${P}`, who: 'admin' },
  { name: 'Bookings', path: '/admin/bookings', who: 'admin' },
  { name: 'Customer profile', path: `/admin/customers/${C}`, who: 'admin' },
  { name: 'POS register', path: '/pos', who: 'staff' },
  { name: 'Kiosk catalogue', path: '/kiosk/catalogue', who: 'device' },
];

/*
 * In the page from the first byte: LCP, and when skeletons are on screen (role=status aria-busy
 * regions and the empty pulsing placeholders). A string, so the bundler can't rewrite it.
 */
const PROBE = `
  window.__perf = { lcp: 0, skeletonFirst: null, skeletonGone: null, showing: false };
  new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__perf.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== 'hidden'; };
  const tick = () => {
    const any = [...document.querySelectorAll('[aria-busy="true"], span[aria-hidden="true"].bg-surface-sunken:empty')].some(visible);
    const now = performance.now();
    if (any && !window.__perf.showing) window.__perf.skeletonFirst ??= now;
    if (!any && window.__perf.showing) window.__perf.skeletonGone = now;
    window.__perf.showing = any;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
`;

interface Run {
  ttfb: number;
  fcp: number;
  content: number;
  skeletonMs: number;
  lcp: number;
  jsKB: number;
  requests: number;
  apiCalls: number;
  slowestApi: string;
  slowestApiMs: number;
  dbCommands: number;
  pageAuthMs: number;
}

const serverLog = `${DIR}/server.log`;
const logSize = () => statSync(serverLog).size;
function serverLines(from: number) {
  const text = readFileSync(serverLog).subarray(from).toString('utf8');
  return text.split('\n').flatMap((l) => {
    try {
      return l.startsWith('{') ? [JSON.parse(l) as Record<string, unknown>] : [];
    } catch {
      return [];
    }
  });
}

async function once(browser: Browser, page: (typeof PAGES)[number]): Promise<Run> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: page.who === 'device' ? { width: 1024, height: 768 } : { width: 1366, height: 900 } });
  await context.addCookies(cookies(page.who));
  await context.addInitScript({ content: PROBE });
  const tab = await context.newPage();
  const cdp = await context.newCDPSession(tab);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: (10 * 1024 * 1024) / 8, uploadThroughput: (5 * 1024 * 1024) / 8 });
  const scripts = new Map<string, number>();
  const types = new Map<string, string>();
  cdp.on('Network.responseReceived', (e: { requestId: string; type: string }) => types.set(e.requestId, e.type));
  cdp.on('Network.loadingFinished', (e: { requestId: string; encodedDataLength: number }) => {
    if (types.get(e.requestId) === 'Script') scripts.set(e.requestId, e.encodedDataLength);
  });
  let requests = 0;
  tab.on('request', () => requests++);
  const api: { url: string; ms: number; timing: string }[] = [];
  tab.on('requestfinished', async (req) => {
    const url = new URL(req.url());
    if (!url.pathname.startsWith('/api/')) return;
    const t = req.timing();
    const res = await req.response();
    api.push({ url: url.pathname, ms: Math.round(t.responseEnd), timing: (await res?.allHeaders())?.['server-timing'] ?? '' });
  });

  const before = logSize();
  await tab.goto(`${ORIGIN}${page.path}`, { waitUntil: 'load' });
  await tab.waitForLoadState('networkidle');
  // Slow machines and `next dev` hydrate late: wait (up to 20 s) for the skeletons to go, then for the network to settle.
  await tab.waitForFunction(() => !(window as unknown as { __perf: { showing: boolean } }).__perf.showing, null, { timeout: 20_000 }).catch(() => undefined);
  await tab.waitForLoadState('networkidle');
  await tab.waitForTimeout(1000);
  const m = await tab.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0;
    const p = (window as unknown as { __perf: { lcp: number; skeletonFirst: number | null; skeletonGone: number | null; showing: boolean } }).__perf;
    return { ttfb: nav.responseStart, fcp, lcp: p.lcp, skeletonFirst: p.skeletonFirst, skeletonGone: p.skeletonGone, showing: p.showing, url: location.pathname };
  });
  if (m.url !== page.path.split('?')[0]) throw new Error(`${page.path} landed on ${m.url} (cookies expired? restart perf:stack)`);
  await context.close();
  await new Promise((r) => setTimeout(r, 300));
  const lines = serverLines(before);
  const slowest = api.sort((a, b) => b.ms - a.ms)[0];
  const content = m.skeletonFirst === null ? m.fcp : (m.skeletonGone ?? NaN);
  return {
    ttfb: m.ttfb,
    fcp: m.fcp,
    content,
    skeletonMs: m.skeletonFirst === null ? 0 : content - m.skeletonFirst,
    lcp: m.lcp,
    jsKB: [...scripts.values()].reduce((n, b) => n + b, 0) / 1024,
    requests,
    apiCalls: api.length,
    slowestApi: slowest ? `${slowest.url.replace(/[0-9a-f]{24}/g, ':id')} (${slowest.timing.replace(/;desc=/g, ' ').replace(/"/g, '')})` : '—',
    slowestApiMs: slowest?.ms ?? 0,
    dbCommands: lines.filter((l) => l.event === 'perf.db').length,
    pageAuthMs: Number(lines.find((l) => l.event === 'perf.span')?.ms ?? 0),
  };
}

const median = (xs: number[]) => {
  const s = xs.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)]! : NaN;
};

async function main() {
  const browser = await chromium.launch();
  const results: Record<string, Run & { runs: Run[] }> = {};
  for (const page of PAGES.filter((p) => !ONLY || p.path === ONLY)) {
    await once(browser, page); // warm the server's own caches (compiled code, connection pool) once
    const runs: Run[] = [];
    for (let i = 0; i < RUNS; i++) runs.push(await once(browser, page));
    const num = (k: keyof Run) => median(runs.map((r) => r[k] as number));
    const mid = runs.slice().sort((a, b) => a.slowestApiMs - b.slowestApiMs)[Math.floor((runs.length - 1) / 2)]!;
    results[page.name] = {
      ttfb: num('ttfb'), fcp: num('fcp'), content: num('content'), skeletonMs: num('skeletonMs'), lcp: num('lcp'), jsKB: num('jsKB'), requests: num('requests'),
      apiCalls: num('apiCalls'), slowestApi: mid.slowestApi, slowestApiMs: num('slowestApiMs'), dbCommands: num('dbCommands'), pageAuthMs: num('pageAuthMs'), runs,
    };
    console.error(`[perf] ${page.name}: content ${Math.round(results[page.name]!.content)} ms`);
  }
  await browser.close();
  writeFileSync(`${DIR}/${LABEL}.json`, JSON.stringify({ label: LABEL, at: new Date().toISOString(), stack, runs: RUNS, results }, null, 2));

  const r0 = (n: number) => (Number.isNaN(n) ? '—' : String(Math.round(n)));
  console.log(`\n${LABEL}: ${stack.mode}, database +${stack.dbLatencyMs} ms per round trip, median of ${RUNS} cold loads\n`);
  console.log('| Page | TTFB | First paint | Content | Skeleton on screen | LCP | JS (KB gz) | Requests | API calls | DB commands | Page sign-in check | Slowest API (ms, Server-Timing) |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [name, r] of Object.entries(results)) {
    console.log(`| ${name} | ${r0(r.ttfb)} | ${r0(r.fcp)} | ${r0(r.content)} | ${r0(r.skeletonMs)} | ${r0(r.lcp)} | ${r0(r.jsKB)} | ${r0(r.requests)} | ${r0(r.apiCalls)} | ${r0(r.dbCommands)} | ${r0(r.pageAuthMs)} | ${r0(r.slowestApiMs)}: ${r.slowestApi} |`);
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
