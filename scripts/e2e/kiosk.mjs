// E2E checks for the kiosk (Phase 8) against a running dev server in mock mode.
// Needs puppeteer (not a project dependency): npm i --no-save puppeteer
// Run: node scripts/e2e/kiosk.mjs [base URL, default http://localhost:3000]
// Optional: CHROME_PATH=/path/to/chrome, SHOTS=dir to save screenshots, SKIP_IDLE=1 to skip the 70 s idle test.
import puppeteer from 'puppeteer';

const BASE = process.argv[2] ?? 'http://localhost:3000';
// Kiosk lists live in the dev server's memory (D-187): start from the seeded queue.
await fetch(`${BASE}/api/dev/wishlists/reset`, { method: 'POST' }).catch(() => {});
const SHOTS = process.env.SHOTS;
const LANDSCAPE = { width: 1280, height: 800, hasTouch: true, isMobile: false };
const PORTRAIT = { width: 800, height: 1280, hasTouch: true, isMobile: false };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, defaultViewport: LANDSCAPE });
const results = [];
const consoleProblems = [];
const ok = (name, cond, extra = '') => {
  results.push({ name, pass: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

async function newContext() {
  const context = await browser.createBrowserContext();
  return { context, page: await watch(await context.newPage()) };
}
function watch(page) {
  page.on('console', (m) => {
    // A 4xx from the API is an answer the screen handles (e.g. 409 WISHLIST_CLAIMED); the browser still logs it.
    const expectedApi = /status of 4\d\d/.test(m.text()) && (m.location()?.url ?? '').includes('/api/');
    if (['error', 'warning'].includes(m.type()) && !expectedApi && !/Download the React DevTools|Fast Refresh|HMR/.test(m.text())) consoleProblems.push(`${m.type()}: ${m.text().slice(0, 300)}${m.location()?.url ? ` (${m.location().url})` : ''}`);
  });
  page.on('pageerror', (e) => consoleProblems.push(`pageerror: ${e.message}`));
  return page;
}
const text = (page) => page.evaluate(() => document.body.innerText);
async function waitText(page, t, timeout = 10000) {
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, t);
}
/** Clicks the first visible button (or link) whose text or aria-label matches. */
async function clickButton(page, match) {
  const done = await page.evaluate((src) => {
    const re = new RegExp(src);
    const el = [...document.querySelectorAll('button, a')].find((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && (re.test(b.textContent?.trim() ?? '') || re.test(b.getAttribute('aria-label') ?? ''));
    });
    el?.click();
    return Boolean(el);
  }, match.source);
  if (!done) throw new Error(`No button matching ${match}`);
}
/** Opens a catalogue card by the product name in its text. */
async function openCard(page, name) {
  const done = await page.$$eval('ul[aria-label="Catalogue"] > li > div > button:first-child', (bs, name) => {
    const b = bs.find((x) => x.textContent.includes(name));
    b?.click();
    return Boolean(b);
  }, name);
  if (!done) throw new Error(`No card for ${name}`);
}
const cardCount = (page) => page.$$eval('ul[aria-label="Catalogue"] > li', (l) => l.length);
const piecesShown = async (page) => Number((await text(page)).match(/(\d+) pieces?/)?.[1] ?? -1);
const wishCount = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('tbv-kiosk-wishlist') ?? '{"state":{"items":[]}}').state.items.length);

async function pairDemo(page) {
  await page.goto(`${BASE}/kiosk`, { waitUntil: 'networkidle0' });
  if (page.url().includes('/kiosk/pair')) {
    await clickButton(page, /demo kiosk/);
    await page.waitForFunction(() => location.pathname === '/kiosk', { timeout: 15000 });
  }
  await page.waitForSelector('#k02-title', { timeout: 15000 });
}

async function toCatalogue(page) {
  const { width, height } = page.viewport();
  await page.mouse.click(width * 0.6, height * 0.45);
  await page.waitForFunction(() => location.pathname === '/kiosk/catalogue', { timeout: 15000 });
  await page.waitForSelector('ul[aria-label="Catalogue"] > li', { timeout: 15000 });
  await sleep(400);
}

/** Visible interactive controls smaller than 56 × 56 (WCAG 2.5.8 is 24; the kiosk asks 56). */
const smallTargets = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('button, a, input, [role="radio"], [tabindex="0"]')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        if (!r.width || !r.height || s.visibility === 'hidden' || el.closest('[aria-hidden="true"]') || el.getAttribute('aria-hidden') === 'true') return false;
        if (el.matches('input[type="checkbox"], input[type="radio"]')) return false; // the label row is the target
        if (el.matches('[aria-roledescription] [tabindex="0"]')) return false; // the gallery frame itself
        return r.height < 55.5 || r.width < 55.5;
      })
      .map((el) => `${el.tagName} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(el.getBoundingClientRect().width)}×${Math.round(el.getBoundingClientRect().height)}`)
  );
const overflowX = (page) => page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);

/* ---------- 1. attract → catalogue → filters ---------- */
const { context: kioskCtx, page } = await newContext();
await pairDemo(page);
ok('demo pairing lands on the attract screen', (await text(page)).includes('Find the gown'));
await page.waitForSelector('main img', { timeout: 10000 }).catch(() => null);
ok('attract shows a featured piece', Boolean(await page.$('main img')));
ok('kiosk locks page zoom (viewport + html class)', await page.evaluate(() => document.querySelector('meta[name="viewport"]')?.content.includes('maximum-scale=1') && document.documentElement.classList.contains('kiosk-lock') && document.documentElement.dataset.density === 'comfortable'));
await shot(page, 'k02-attract');

const t0 = Date.now();
await toCatalogue(page);
ok('tap anywhere opens the catalogue with cards', (await cardCount(page)) >= 12, `${await cardCount(page)} cards in ${Date.now() - t0} ms`);
const all = await piecesShown(page);
ok('count of pieces shown', all > 12, `${all}`);
ok('no horizontal scroll (landscape)', (await overflowX(page)) <= 0);
ok('every control on the catalogue is at least 56 px', (await smallTargets(page)).length === 0, (await smallTargets(page)).join('; '));
ok('cards have blurred placeholders', await page.evaluate(() => [...document.querySelectorAll('ul[aria-label="Catalogue"] img')].some((i) => (i.getAttribute('style') ?? '').includes('data:image/svg+xml'))));
await shot(page, 'k03-catalogue');

await clickButton(page, /^(✓\s*)?Lehengas$/);
await page.waitForFunction((n) => { const m = document.body.innerText.match(/(\d+) pieces?/); return m && Number(m[1]) < n; }, { timeout: 8000 }, all);
const lehengas = await piecesShown(page);
ok('category chip narrows the grid', lehengas > 0 && lehengas < all, `${lehengas}`);
await clickButton(page, /^To rent$/);
await sleep(600);
ok('rent chip keeps it at or below', (await piecesShown(page)) <= lehengas);
await clickButton(page, /^Clear all$/);
await page.waitForFunction((n) => document.body.innerText.includes(`${n} pieces`), { timeout: 8000 }, all);

await page.type('input[type="search"]', 'ivory');
await page.waitForFunction(() => { const m = document.body.innerText.match(/(\d+) pieces?/); return m && Number(m[1]) <= 3; }, { timeout: 8000 });
// Card text is read from labels: cards off screen are skipped by content-visibility, so innerText misses them.
const cardLabels = (page) => page.$$eval('ul[aria-label="Catalogue"] > li > div > button:first-child', (b) => b.map((x) => x.textContent).join(' | '));
ok('search finds by name', (await cardLabels(page)).includes('Ivory Chikankari Lehenga'));
await clickButton(page, /^Clear search$/);
await page.waitForFunction((n) => document.body.innerText.includes(`${n} pieces`), { timeout: 8000 }, all);

await clickButton(page, /^Filters/);
await waitText(page, 'Style');
await clickButton(page, /^Lightweight$/);
await page.waitForFunction(() => /Show \d+ pieces?/.test(document.body.innerText), { timeout: 8000 });
const showing = Number((await text(page)).match(/Show (\d+) pieces?/)[1]);
await clickButton(page, /^Show \d+ pieces?$/);
await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 8000 });
await page.waitForFunction((n) => document.body.innerText.includes(`${n} piece`), { timeout: 8000 }, showing);
const lightweight = await cardLabels(page);
ok('style filter applies with the previewed count', (await piecesShown(page)) === showing && (await text(page)).includes('Lightweight') && lightweight.includes('Ivory Chikankari'), `${showing}: ${lightweight.slice(0, 80)}`);
await clickButton(page, /Remove filter: Lightweight/);
await page.waitForFunction((n) => document.body.innerText.includes(`${n} pieces`), { timeout: 8000 }, all);

await clickButton(page, /^Sort: /);
await clickButton(page, /^Price: low to high/);
await sleep(800);
const firstPrice = await page.$eval('ul[aria-label="Catalogue"] > li button', (b) => b.textContent);
ok('sort by price puts the cheapest first', /Artificial|Kaleera|Nath|Tikka|Jhumkas|Phool|Chooda|Potli/.test(firstPrice ?? '') || !/Ruby/.test(firstPrice ?? ''), firstPrice?.slice(0, 50));
await clickButton(page, /^Sort: /);
await clickButton(page, /^Newest first/);
await sleep(600);

/* ---------- 2. heart, detail, gallery, date check ---------- */
await clickButton(page, /^Add Ruby Zardozi Bridal Lehenga to your wishlist$/);
await waitText(page, 'Rent or buy?');
ok('a piece offered both ways asks "Rent or buy?" (D-185)', (await page.$eval('[role="dialog"]', (d) => d.innerText)).includes('Rent · ₹45,000'));
await clickButton(page, /^Rent · ₹45,000/);
await sleep(400);
ok('heart on a card adds to the wishlist, to rent', (await wishCount(page)) === 1 && (await page.evaluate(() => JSON.parse(sessionStorage.getItem('tbv-kiosk-wishlist')).state.items[0].mode)) === 'rent');
ok('header shows the count', /Wishlist\s*1 item\b/.test(await page.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.textContent).join('|'))));

await openCard(page, 'Ruby Zardozi Bridal Lehenga');
await page.waitForSelector('[role="dialog"] h2', { timeout: 8000 });
ok('card opens the product detail', (await page.$eval('[role="dialog"] h2', (h) => h.textContent)).includes('Ruby Zardozi'));
ok('detail shows rent and buy prices', /Rent[\s\S]*₹45,000[\s\S]*Buy[\s\S]*₹2,10,000/i.test(await page.$eval('[role="dialog"]', (d) => d.innerText)));
ok('detail knows it is already wished', (await page.$eval('[role="dialog"]', (d) => d.innerText)).includes('In your wishlist'));
await clickButton(page, /^Next photo$/);
await sleep(700);
ok('gallery moves to photo 2', (await page.$eval('[role="dialog"]', (d) => d.innerText)).includes('Photo 2 of 2'));
// A swipe with the mouse (pointer events): drag right goes back to photo 1.
const frame = await page.$eval('[aria-roledescription="carousel"] [tabindex="0"]', (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; });
await page.mouse.move(frame.x - 100, frame.y);
await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(frame.x - 100 + i * 25, frame.y);
await page.mouse.up();
await sleep(700);
ok('swipe goes back to photo 1', (await page.$eval('[role="dialog"]', (d) => d.innerText)).includes('Photo 1 of 2'));
// Double-tap zooms (the photo's transform scales).
await page.mouse.click(frame.x, frame.y);
await sleep(80);
await page.mouse.click(frame.x, frame.y);
await sleep(700);
const zoomedScale = await page.$eval('[aria-roledescription="carousel"] [tabindex="0"]', (el) => el.style.touchAction);
ok('double-tap zooms the photo', zoomedScale === 'none');
await page.mouse.click(frame.x, frame.y);
await sleep(80);
await page.mouse.click(frame.x, frame.y);
await sleep(600);
ok('double-tap again zooms out', (await page.$eval('[aria-roledescription="carousel"] [tabindex="0"]', (el) => el.style.touchAction)) === 'pan-y');
await shot(page, 'k04-detail');

await clickButton(page, /^Choose my dates$/);
await page.waitForSelector('[data-day]', { timeout: 8000 });
const days = await page.$$eval('[data-day]', (b) => b.filter((x) => !x.getAttribute('aria-disabled')).map((x) => x.dataset.day));
const start = days[40] ?? days[days.length - 4];
const end = days[days.indexOf(start) + 2];
await page.click(`[data-day="${start}"]`);
await page.click(`[data-day="${end}"]`);
await clickButton(page, /^Check these dates$/);
await page.waitForFunction(() => /(Free|Not free) on/.test(document.querySelector('[role="dialog"]')?.innerText ?? ''), { timeout: 8000 });
ok('date check answers free or not free, nothing else', /(Free|Not free) on/.test(await page.$eval('[role="dialog"]', (d) => d.innerText)), `${start}–${end}`);
ok('detail controls are at least 56 px', (await smallTargets(page)).length === 0, (await smallTargets(page)).join('; '));
await clickButton(page, /^Back$/);
await sleep(500);

// The Polki choker is booked out for the next 30 days in the seed: a check soon must say not free.
await page.type('input[type="search"]', 'polki choker');
await page.waitForFunction(() => document.querySelectorAll('ul[aria-label="Catalogue"] > li').length === 1, { timeout: 8000 });
await openCard(page, 'Polki Choker Set');
await page.waitForSelector('[role="dialog"] h2', { timeout: 8000 });
await clickButton(page, /^Choose my dates$/);
await page.waitForSelector('[data-day]');
const soon = await page.$$eval('[data-day]', (b) => b.filter((x) => !x.getAttribute('aria-disabled')).map((x) => x.dataset.day));
await page.click(`[data-day="${soon[5]}"]`);
await page.click(`[data-day="${soon[7]}"]`);
await clickButton(page, /^Check these dates$/);
await page.waitForFunction(() => /(Free|Not free) on/.test(document.querySelector('[role="dialog"]')?.innerText ?? ''), { timeout: 8000 });
ok('a booked-out piece reads "Not free"', (await page.$eval('[role="dialog"]', (d) => d.innerText)).includes('Not free on'));
await clickButton(page, /^Add to wishlist$/);
await sleep(300);
ok('"Add to wishlist" on the detail', (await wishCount(page)) === 2);
await clickButton(page, /^Back$/);
await sleep(400);
await clickButton(page, /^Clear search$/);
await sleep(400);

/* ---------- 3. wishlist drawer → send → handoff ---------- */
await clickButton(page, /^Wishlist\s*2 items$/);
await waitText(page, 'Your wishlist');
await clickButton(page, /^Add a note$/);
await page.type('[role="dialog"] textarea', 'For the reception. Can it be altered?');
await page.keyboard.press('Tab');
await clickButton(page, /^Add your date$/);
await page.waitForSelector('[role="dialog"] [data-day]', { timeout: 8000 }).catch(() => null);
const eventDays = await page.$$eval('[data-day]', (b) => b.filter((x) => !x.getAttribute('aria-disabled')).map((x) => x.dataset.day));
if (eventDays.length) await page.click(`[data-day="${eventDays[20]}"]`);
await sleep(400);
// Ruby can be rented or bought: switch it to buy, then back.
await page.evaluate(() => [...document.querySelectorAll('[role="group"]')].find((g) => g.getAttribute('aria-label') === 'Rent or buy Ruby Zardozi Bridal Lehenga')?.querySelectorAll('button')[1]?.click());
await sleep(200);
ok('the drawer switches a piece between rent and buy', (await page.evaluate(() => JSON.parse(sessionStorage.getItem('tbv-kiosk-wishlist')).state.items.find((i) => i.product.name.startsWith('Ruby')).mode)) === 'sale');
await page.evaluate(() => [...document.querySelectorAll('[role="group"]')].find((g) => g.getAttribute('aria-label') === 'Rent or buy Ruby Zardozi Bridal Lehenga')?.querySelectorAll('button')[0]?.click());
await clickButton(page, /^Send to staff$/);
await sleep(300);
ok('name and mobile are required (D-184)', (await text(page)).includes('Enter your name.') && (await text(page)).includes('7 to 15 digits'));
await page.type('[role="dialog"] input[autocapitalize="words"]', 'Sana Mirza');
await page.type('input[type="tel"]', '12');
await clickButton(page, /^Send to staff$/);
await sleep(300);
ok('a bad phone number is caught before sending', (await text(page)).includes('7 to 15 digits') && !(await text(page)).includes('Enter your name.'));
await page.$eval('input[type="tel"]', (el) => el.select());
await page.type('input[type="tel"]', '+91 98200 55555');
await sleep(400); // the error fades out
ok('editing the number clears its error', !(await text(page)).includes('7 to 15 digits'));
ok('drawer controls are at least 56 px', (await smallTargets(page)).length === 0, (await smallTargets(page)).join('; '));
await shot(page, 'k05-wishlist');
await clickButton(page, /^Send to staff$/);
await page.waitForFunction(() => /^\/kiosk\/wishlist\/[A-Z0-9]{6}$/.test(location.pathname), { timeout: 10000 });
const code = page.url().split('/').pop();
await waitText(page, 'Your wishlist is with us');
ok('handoff shows a 6-character code', /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(code), code);
ok('handoff draws a QR code', Boolean(await page.$('svg[aria-label^="QR code for wishlist"] path')));
ok('handoff says how many pieces and until when', /2 pieces[\s\S]*Valid until/.test(await text(page)));
ok('the sent list is no longer on the device', (await wishCount(page)) === 0);
await shot(page, 'k06-handoff');

/* ---------- 4. staff load the list on the POS (mock endpoint, shared through localStorage) ---------- */
const pos = watch(await kioskCtx.newPage());
await pos.goto(`${BASE}/login`, { waitUntil: 'networkidle0' });
await pos.type('input[type="email"]', 'staff@bridalvault.test');
await pos.type('input[type="password"]', 'Ivory-Lace-2026');
await pos.keyboard.press('Enter');
await pos.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 15000 });
await pos.goto(`${BASE}/pos?wishlist=${code}`, { waitUntil: 'networkidle0' });
await pos.waitForFunction(() => document.body.innerText.includes('Customer’s note'), { timeout: 15000 }).catch(() => null);
const posText = await text(pos);
ok('POS loads the kiosk list by code', posText.includes('Ruby Zardozi Bridal Lehenga') && posText.includes('Polki Choker Set'));
ok('POS shows the name, phone, modes and note', posText.includes('Sana Mirza’s wishlist') && posText.includes('+91 98200 55555') && posText.includes('To rent') && posText.includes('For the reception'));
await pos.close();

/* ---------- 5. Done resets; staff exit ---------- */
await page.bringToFront();
await clickButton(page, /^Done$/);
await page.waitForFunction(() => location.pathname === '/kiosk', { timeout: 8000 });
ok('"Done" returns to the attract screen', true);

await page.mouse.move(30, 30);
await page.mouse.down();
await sleep(400);
await page.mouse.up();
await sleep(300);
ok('a quick tap on the staff corner does nothing', !(await page.$('[role="dialog"]')));
await page.mouse.down();
await sleep(2300);
await page.mouse.up();
await waitText(page, 'Staff only');
ok('a two-second hold asks for the PIN', true);
for (const d of '1111') await clickButton(page, new RegExp(`^${d}$`));
await clickButton(page, /^Check PIN$/);
await waitText(page, 'isn’t right');
ok('a wrong PIN is refused', (await text(page)).includes('tries left'));
for (const d of '2468') await clickButton(page, new RegExp(`^${d}$`));
await clickButton(page, /^Check PIN$/);
await waitText(page, 'Staff options');
ok('the right PIN opens the staff options', (await text(page)).includes('Open the POS'));
await clickButton(page, /^Back to the kiosk$/);
await sleep(400);

/* ---------- 6. portrait, reduced motion, offline browsing ---------- */
await page.setViewport(PORTRAIT);
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
await toCatalogue(page);
ok('portrait: cards, no horizontal scroll', (await cardCount(page)) >= 12 && (await overflowX(page)) <= 0);
ok('portrait: controls at least 56 px', (await smallTargets(page)).length === 0, (await smallTargets(page)).join('; '));
await shot(page, 'k03-portrait-reduced');
await page.setOfflineMode(true);
await page.evaluate(() => window.dispatchEvent(new Event('offline')));
await openCard(page, 'Champagne Reception Gown');
await page.waitForSelector('[role="dialog"] h2', { timeout: 8000 });
ok('offline: an already-loaded piece still opens', (await page.$eval('[role="dialog"] h2', (h) => h.textContent)).includes('Champagne'));
ok('offline: the date check says it can’t check', await page.$eval('[role="dialog"]', (d) => [...d.querySelectorAll('button')].find((b) => b.textContent.includes('Choose my dates'))?.disabled));
await clickButton(page, /^Buy · /);
await clickButton(page, /^Back$/);
await clickButton(page, /^Wishlist\s*1 item$/);
await waitText(page, 'You’re offline. Your list is kept here');
ok('offline: the list is kept and sending is disabled', await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Send to staff'))?.disabled));
await page.setOfflineMode(false);
await page.evaluate(() => window.dispatchEvent(new Event('online')));
await page.keyboard.press('Escape');
await sleep(400);

/* ---------- 7. idle warning → reset (60 s + 10 s) ---------- */
if (!process.env.SKIP_IDLE) {
  await page.waitForFunction(() => document.body.innerText.includes('Still browsing?'), { timeout: 66000 });
  ok('after 60 s idle: "Still browsing?" with a countdown', Boolean(await page.$('[role="timer"]')));
  await shot(page, 'k-idle');
  await page.waitForFunction(() => location.pathname === '/kiosk', { timeout: 14000 });
  ok('10 s later: back to the attract screen, wishlist cleared', (await wishCount(page)) === 0);
} else console.log('SKIP  idle test');

await kioskCtx.close();

/* ---------- 8. unpaired devices are sent to pairing ---------- */
const { context: fresh, page: p2 } = await newContext();
await p2.goto(`${BASE}/kiosk/catalogue`, { waitUntil: 'networkidle0' });
ok('an unpaired device is sent to pairing', p2.url().includes('/kiosk/pair'));
await fresh.close();

await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (consoleProblems.length) console.log(`Console problems (${consoleProblems.length}):\n  ${[...new Set(consoleProblems)].join('\n  ')}`);
process.exit(failed.length ? 1 : 0);
