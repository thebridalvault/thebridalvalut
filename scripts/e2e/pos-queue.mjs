// E2E: kiosk lists → POS queue → bill (D-184 to D-188), across separate browsers. Each browser
// context has its own cookies and storage, like a kiosk tablet and a POS computer; they share lists
// only through the server (the dev store in mock mode, D-187).
// Needs puppeteer (npm i --no-save puppeteer) and a dev server in mock mode.
// Run: node scripts/e2e/pos-queue.mjs [base URL, default http://localhost:3000]
import puppeteer from 'puppeteer';

const BASE = process.argv[2] ?? 'http://localhost:3000';
const SHOTS = process.env.SHOTS;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, defaultViewport: { width: 1366, height: 900 } });
const results = [];
const consoleProblems = [];
const ok = (name, cond, extra = '') => {
  results.push({ name, pass: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

async function device() {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('console', (m) => {
    const expectedApi = /status of 4\d\d/.test(m.text()) && (m.location()?.url ?? '').includes('/api/');
    if (['error', 'warning'].includes(m.type()) && !expectedApi && !/Download the React DevTools|Fast Refresh|HMR/.test(m.text())) consoleProblems.push(`${m.type()}: ${m.text().slice(0, 300)}`);
  });
  page.on('pageerror', (e) => consoleProblems.push(`pageerror: ${e.message}`));
  return page;
}
const text = (page) => page.evaluate(() => document.body.innerText);
const dialogText = (page) => page.evaluate(() => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].map((d) => d.innerText).join('\n'));
async function waitText(page, t, timeout = 10000) {
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, t);
}
async function clickButton(page, match) {
  const done = await page.evaluate((src) => {
    const re = new RegExp(src);
    const el = [...document.querySelectorAll('button')].reverse().find((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !b.disabled && (re.test(b.textContent?.trim() ?? '') || re.test(b.getAttribute('aria-label') ?? ''));
    });
    el?.click();
    return Boolean(el);
  }, match.source);
  if (!done) throw new Error(`No button matching ${match}`);
}

/** A customer on a kiosk tablet: hearts pieces (choosing rent or buy when asked), fills in their details, sends. */
async function kioskSends(name, phone, picks) {
  const page = await device();
  await page.goto(`${BASE}/kiosk/pair`, { waitUntil: 'networkidle0' });
  await page.evaluate(() => (document.cookie = 'tbv_device=e2e-tablet; path=/'));
  await page.goto(`${BASE}/kiosk/catalogue`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('ul[aria-label="Catalogue"] > li', { timeout: 15000 });
  for (const [product, mode] of picks) {
    await clickButton(page, new RegExp(`^Add ${product.replace(/[()]/g, '\\$&')} to your wishlist$`));
    await sleep(300);
    if ((await dialogText(page)).includes('Rent or buy?')) await clickButton(page, mode === 'rent' ? /^Rent · / : /^Buy · /);
    await sleep(300);
  }
  await clickButton(page, /^Wishlist\s*\d+ items?$/);
  await waitText(page, 'Your details');
  await page.type('[role="dialog"] input[autocapitalize="words"]', name);
  await page.type('[role="dialog"] input[type="tel"]', phone);
  await clickButton(page, /^Send to staff$/);
  await page.waitForFunction(() => /^\/kiosk\/wishlist\/[A-Z0-9]{6}$/.test(location.pathname), { timeout: 10000 });
  const code = page.url().split('/').pop();
  await page.browserContext().close();
  return code;
}

async function staffTerminal(email = 'staff@bridalvault.test') {
  const page = await device();
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0' });
  await page.type('input[type="email"]', email);
  await page.type('input[type="password"]', 'Ivory-Lace-2026');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 15000 });
  await page.goto(`${BASE}/pos`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-scan-input]', { timeout: 15000 });
  await page.evaluate(() => localStorage.removeItem('tbv-pos-cart'));
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-scan-input]', { timeout: 15000 });
  await sleep(300);
  return page;
}

async function openQueue(page) {
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('F9');
  await waitText(page, 'First sent, first served');
  await page.waitForFunction(() => !document.querySelector('[aria-label="Loading kiosk lists"]'), { timeout: 10000 });
  await sleep(300);
}
const NAMES = ['Aditi Rao', 'Ananya Iyer', 'Meghna Nair', 'Zara Khan'];
const names = (rows) => rows.map((r) => NAMES.find((n) => r.includes(n)) ?? '?').join(' → ');
const queueRows = (page) => page.$$eval('ol[aria-label^="Kiosk lists"] > li', (lis) => lis.map((li) => li.innerText));
async function openRow(page, name) {
  await page.evaluate((name) => [...document.querySelectorAll('ol[aria-label^="Kiosk lists"] > li')].find((li) => li.innerText.includes(name))?.querySelector('button')?.click(), name);
}
/** Accepts the "asked first" and "hold the current sale" confirmations, if they appear. */
async function acceptConfirms(page, rounds = 2) {
  for (let i = 0; i < rounds; i++) {
    await sleep(700);
    const t = await dialogText(page);
    if (/anyway$/m.test(t) || t.includes('asked for this first') || t.includes('asked for some of these first')) await clickButton(page, /anyway$/);
    else if (t.includes('Hold the current sale')) await clickButton(page, /^Hold and open$/);
  }
}

await fetch(`${BASE}/api/dev/wishlists/reset`, { method: 'POST' });

/* ---------- 1. Two customers on two tablets ---------- */
const meghna = await kioskSends('Meghna Nair', '+91 98450 87123', [['Ruby Zardozi Bridal Lehenga', 'rent'], ['Zardozi Potli Bag', 'sale']]);
const zara = await kioskSends('Zara Khan', '+91 90123 45678', [['Ruby Zardozi Bridal Lehenga', 'rent'], ['Gold Zari Juttis', 'sale']]);
ok('two tablets send lists with codes', /^[A-Z0-9]{6}$/.test(meghna) && /^[A-Z0-9]{6}$/.test(zara) && meghna !== zara, `${meghna}, ${zara}`);

/* ---------- 2. The POS computer sees them in send order ---------- */
const pos = await staffTerminal();
await waitText(pos, 'Kiosk lists');
await sleep(800);
ok('status bar counts the waiting lists', /Kiosk lists\s*4\s*waiting/.test(await pos.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.textContent).join('|'))));
await openQueue(pos);
let rows = await queueRows(pos);
ok('queue is first sent, first served', rows.length === 4 && ['Aditi Rao', 'Ananya Iyer', 'Meghna Nair', 'Zara Khan'].every((n, i) => rows[i]?.includes(n)), names(rows));
ok('each row shows name, mobile, time sent and pieces', rows[2].includes('+91 98450 87123') && /Sent \d{1,2}:\d{2}/.test(rows[2]) && rows[2].includes('2 pieces'));
ok('the first list is marked Next', /Aditi Rao\s*Next/.test(rows[0]));
ok('a later list warns about a piece an earlier one asked for first', rows[3].includes('Ruby Zardozi Bridal Lehenga: Meghna Nair (#3) asked first'));
await shot(pos, 'queue');

/* ---------- 3. Open Meghna's list: known number, chosen modes, live prices ---------- */
await openRow(pos, 'Meghna Nair');
await acceptConfirms(pos);
await waitText(pos, 'pieces on the counter');
await sleep(600);
let t = await text(pos);
ok('her pieces fill the cart', (await pos.$$eval('article', (a) => a.length)) === 2 && t.includes(`Wishlist ${meghna}`));
ok('the rent choice arrives as a rental line (dates to set)', Boolean(await pos.$('button[aria-label="Choose rental dates for Ruby Zardozi Bridal Lehenga"]')));
ok('a number on file attaches the customer', t.includes('Meghna Nair') && !t.includes('From the kiosk:'));
ok('amounts are filled from live prices', t.includes('₹45,000') && t.includes('₹2,200'));

/* ---------- 4. A second terminal can't open the same list ---------- */
const pos2 = await staffTerminal('owner@bridalvault.test');
await openQueue(pos2);
ok('an opened list leaves the queue everywhere', !(await queueRows(pos2)).some((r) => r.includes('Meghna Nair')));
ok('with Meghna served, Zara’s warning about the lehenga is gone', !(await queueRows(pos2)).find((r) => r.includes('Zara Khan'))?.includes('asked first'));
await pos2.type('[role="dialog"] footer input', meghna);
await pos2.keyboard.press('Enter');
await waitText(pos2, 'already opened this list');
ok('typing its code on another terminal says who has it (E14)', true);
await pos2.browserContext().close();

/* ---------- 5. Zara's list while Meghna's sale is on the counter: hold, new customer, bill ---------- */
await pos.bringToFront();
await openQueue(pos);
await openRow(pos, 'Zara Khan');
await sleep(700);
ok('an open sale is held first, after a confirm', (await dialogText(pos)).includes('Hold the current sale and open Zara’s list?'));
await acceptConfirms(pos);
await waitText(pos, 'pieces on the counter');
await sleep(600);
t = await text(pos);
ok('the previous sale went to Held carts', /Held carts\s*1/.test(await pos.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.textContent).join('|'))));
ok('a new number offers one-tap "Add as new customer"', t.includes('From the kiosk:') && t.includes('Zara Khan') && t.includes('+91 90123 45678'));
await clickButton(pos, /^Add as new customer$/);
await waitText(pos, 'Add and use');
const prefill = await pos.evaluate(() => [...document.querySelectorAll('[role="dialog"] input')].slice(0, 2).map((i) => i.value));
ok('quick add is prefilled with the kiosk name and number', prefill[0] === 'Zara Khan' && prefill[1] === '+91 90123 45678', prefill.join(' | '));
await clickButton(pos, /^Add and use$/);
await sleep(1200);
ok('the new customer is on the sale', !(await text(pos)).includes('From the kiosk:') && (await text(pos)).includes('Zara Khan'));
await shot(pos, 'queue-opened');
// Bill only the juttis today (the lehenga's dates come later): remove it, then cash.
await clickButton(pos, /^Remove Ruby Zardozi Bridal Lehenga$/);
await sleep(400);
await pos.click('#pos-pay-amount');
await (await pos.$('[role="radio"][data-value="Cash"]')).click();
const received = await pos.$('input[aria-label="Cash received"]');
await received.click();
await received.type('5000');
await sleep(200);
ok('the sale is priced and change worked out', /Change due: ₹1,600/.test(await text(pos)), (await text(pos)).match(/Change due: [^\n]+/)?.[0]);
await pos.keyboard.press('F4');
await waitText(pos, 'Sale complete', 10000);
ok('the kiosk list bills like any sale', true);
await clickButton(pos, /^New sale$/);
await sleep(400);

/* ---------- 6. Dismiss (customer left) and the manual flow ---------- */
await openQueue(pos);
await pos.evaluate(() => [...document.querySelectorAll('ol[aria-label^="Kiosk lists"] > li')].find((li) => li.innerText.includes('Ananya Iyer'))?.querySelectorAll('button')[1]?.click());
await waitText(pos, 'off the queue?');
await clickButton(pos, /^Dismiss list$/);
await sleep(1000);
rows = await queueRows(pos);
ok('dismiss takes a list off the queue', rows.length === 1 && rows[0].includes('Aditi Rao'), names(rows));
await pos.keyboard.press('Escape');
await sleep(400);
await pos.evaluate(() => document.activeElement?.blur());
await pos.keyboard.type('TBV0100354', { delay: 5 });
await pos.keyboard.press('Enter');
await waitText(pos, 'Added Zardozi Potli Bag');
ok('the manual scan flow still works next to the queue', true);

await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (consoleProblems.length) console.log(`Console problems (${consoleProblems.length}):\n  ${[...new Set(consoleProblems)].join('\n  ')}`);
process.exit(failed.length ? 1 : 0);
