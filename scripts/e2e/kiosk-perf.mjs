// Kiosk performance checks (Phase 8) against a production build in mock mode:
//   npm run build && npx next start -p 3100, then node scripts/e2e/kiosk-perf.mjs http://localhost:3100
//   REDUCED=1 runs it with prefers-reduced-motion; CPU=6 changes the slowdown (default 4).
// A "mid-range tablet" here is Chrome with 4x CPU slowdown and a 4G-class connection. Headless
// Chrome has no GPU compositing, so frame times are pessimistic; confirm on the real tablet.
import puppeteer from 'puppeteer';

const BASE = process.argv[2] ?? 'http://localhost:3100';
const CPU = Number(process.env.CPU ?? 4);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, defaultViewport: { width: 1280, height: 800, hasTouch: true } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tabletPage(query = '') {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setCookie({ name: 'tbv_device', value: 'perf', url: BASE });
  const cdp = await page.createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await page.emulateCPUThrottling(CPU);
  if (process.env.REDUCED) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  // ~4G: 9 Mbit/s down, 1.5 up, 60 ms round trip.
  await page.emulateNetworkConditions({ download: (9 * 1024 * 1024) / 8, upload: (1.5 * 1024 * 1024) / 8, latency: 60 });
  await page.evaluateOnNewDocument(() => {
    // First catalogue card on screen, and the largest contentful paint.
    new MutationObserver((_, obs) => {
      if (document.querySelector('ul[aria-label="Catalogue"] > li img')) {
        window.__firstCard = performance.now();
        obs.disconnect();
      }
    }).observe(document, { childList: true, subtree: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__lcp = e.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  });
  return { context, page, cdp, query };
}

/** Frame intervals while `drive` runs (ms). */
async function frames(page, drive, ms = 2500) {
  await page.evaluate(() => {
    window.__frames = [];
    let last = performance.now();
    const tick = (t) => {
      window.__frames.push(t - last);
      last = t;
      if (window.__recording) requestAnimationFrame(tick);
    };
    window.__recording = true;
    requestAnimationFrame(tick);
  });
  await drive();
  await sleep(ms);
  const f = await page.evaluate(() => {
    window.__recording = false;
    return window.__frames.slice(2);
  });
  const sorted = [...f].sort((a, b) => a - b);
  const p = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]?.toFixed(1);
  const fps = (1000 / (f.reduce((a, b) => a + b, 0) / f.length)).toFixed(0);
  const long = f.filter((x) => x > 20).length;
  return `${fps} fps avg, p50 ${p(0.5)} ms, p95 ${p(0.95)} ms, ${long}/${f.length} frames over 20 ms`;
}

const rows = [];
const report = (name, value) => {
  rows.push([name, value]);
  console.log(`${name.padEnd(52)} ${value}`);
};

/* Cold start straight into the catalogue (nothing cached, nothing prefetched). */
for (const query of ['', '?scenario=bulk']) {
  const { context, page, cdp } = await tabletPage();
  let bytes = 0;
  cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
  const t0 = Date.now();
  await page.goto(`${BASE}/kiosk/catalogue${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__firstCard, { timeout: 30000 });
  await sleep(1500);
  const { firstCard, lcp } = await page.evaluate(() => ({ firstCard: window.__firstCard, lcp: window.__lcp }));
  report(`cold catalogue${query}: first card / LCP`, `${firstCard.toFixed(0)} ms / ${lcp?.toFixed(0)} ms (load event ${Date.now() - t0} ms, ${(bytes / 1024).toFixed(0)} KB over the wire)`);

  await page.mouse.move(640, 400);
  report(`scroll the grid${query} (wheel, 25 px/frame)`, await frames(page, async () => {
    for (let i = 0; i < 60; i++) {
      await page.mouse.wheel({ deltaY: 120 });
      await sleep(16);
    }
  }));
  await context.close();
}

/* The usual way in: the attract screen prefetches, then a tap. */
{
  const { context, page } = await tabletPage();
  await page.goto(`${BASE}/kiosk`, { waitUntil: 'networkidle0' });
  await sleep(1500);
  const t0 = await page.evaluate(() => performance.now());
  await page.mouse.click(700, 400);
  await page.waitForFunction(() => document.querySelector('ul[aria-label="Catalogue"] > li img'), { timeout: 20000 });
  const t1 = await page.evaluate(() => performance.now());
  report('attract → tap → catalogue on screen', `${(t1 - t0).toFixed(0)} ms`);
  await sleep(1500);

  report('card press (lift + image zoom)', await frames(page, async () => {
    const card = await page.$('ul[aria-label="Catalogue"] > li:nth-child(2) button');
    const box = await card.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 100);
    await page.mouse.down();
    await sleep(400);
    await page.mouse.up();
  }, 1200));
  await sleep(1500);

  report('wishlist drawer slide in and out', await frames(page, async () => {
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Wishlist'))?.click());
    await sleep(700);
    await page.keyboard.press('Escape');
  }, 1200));

  await page.evaluate(() => [...document.querySelectorAll('ul[aria-label="Catalogue"] > li > div > button:first-child')].find((b) => b.textContent.includes('Ruby Zardozi'))?.click());
  await page.waitForSelector('[aria-roledescription="carousel"] [tabindex="0"]', { timeout: 15000 }).catch(() => null);
  await sleep(1500);
  const frame = await page.$('[aria-roledescription="carousel"] [tabindex="0"]');
  if (frame) {
    const b = await frame.boundingBox();
    report('gallery swipe (finger-follow + spring)', await frames(page, async () => {
      await page.mouse.move(b.x + b.width * 0.8, b.y + b.height / 2);
      await page.mouse.down();
      for (let i = 0; i < 20; i++) {
        await page.mouse.move(b.x + b.width * (0.8 - i * 0.03), b.y + b.height / 2);
        await sleep(16);
      }
      await page.mouse.up();
    }, 1200));
  } else report('gallery swipe', 'skipped: the Ruby card was not on page 1');
  await context.close();
}

await browser.close();
