// E2E checks for the POS register (Phase 5) against a running dev server in mock mode.
// Needs puppeteer (not a project dependency): npm i --no-save puppeteer
// Run: node scripts/e2e/pos.mjs [base URL, default http://localhost:3000]
// Optional: CHROME_PATH=/path/to/chrome, SHOTS=dir to save screenshots.
import puppeteer from 'puppeteer';

const BASE = process.argv[2] ?? 'http://localhost:3000';
// Kiosk lists live in the dev server's memory (D-187): start from the seeded queue.
await fetch(`${BASE}/api/dev/wishlists/reset`, { method: 'POST' }).catch(() => {});
const SHOTS = process.env.SHOTS;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, defaultViewport: { width: 1366, height: 900 } });
const results = [];
const consoleProblems = [];
const ok = (name, cond, extra = '') => {
  results.push({ name, pass: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Each page gets its own browser context, so sessions (cookies, storage) never leak between runs. */
async function newPage() {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('console', (m) => {
    // A 4xx from the API is an answer the screen handles (e.g. 409 WISHLIST_CLAIMED); the browser still logs it.
    const expectedApi = /status of 4\d\d/.test(m.text()) && (m.location()?.url ?? '').includes('/api/');
    if (['error', 'warning'].includes(m.type()) && !expectedApi && !/Download the React DevTools|Fast Refresh|HMR/.test(m.text())) consoleProblems.push(`${m.type()}: ${m.text().slice(0, 300)}${m.location()?.url ? ` (${m.location().url})` : ''}`);
  });
  page.on('pageerror', (e) => consoleProblems.push(`pageerror: ${e.message}`));
  return page;
}

async function login(page, email) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0' });
  await page.type('input[type="email"]', email);
  await page.type('input[type="password"]', 'Ivory-Lace-2026');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 15000 });
}

const text = (page) => page.evaluate(() => document.body.innerText);
const activeDesc = (page) => page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}#${a.id}[${a.getAttribute('data-day') ?? ''}]${a.getAttribute('aria-label') ?? a.textContent?.slice(0, 40)}` : 'none'; });
/** A keyboard-wedge scanner: characters a few ms apart, then Enter. */
async function scan(page, code) {
  // Real keydown/keyup per character, ~5 ms apart, like a keyboard-wedge scanner.
  await page.keyboard.type(code, { delay: 5 });
  await page.keyboard.press('Enter');
}
async function blur(page) { await page.evaluate(() => (document.activeElement)?.blur()); }
async function waitText(page, t, timeout = 8000) {
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, t);
}
/** The discount button's label is split across text and a <kbd>, so find it by both. */
const discountDisabled = (page) => page.$$eval('button', (bs) => bs.find((b) => /^(Add|Edit)\s*F6$/.test(b.textContent?.trim() ?? ''))?.disabled ?? null);
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

async function openRegister(page, query = '') {
  await page.goto(`${BASE}/pos${query}`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-scan-input]', { timeout: 15000 });
  await sleep(300);
}

async function clearStorage(page) {
  await page.evaluate(() => localStorage.removeItem('tbv-pos-cart'));
}

/* ---------- 1. Full rental checkout with keyboard and scanner only ---------- */
{
  const page = await newPage();
  await login(page, 'staff@bridalvault.test');
  await openRegister(page);
  await clearStorage(page);
  await openRegister(page);
  ok('scan field has focus on load', await page.evaluate(() => document.activeElement?.hasAttribute('data-scan-input')));
  ok('top strip says Scanner ready', (await text(page)).includes('Scanner ready'));
  await blur(page);
  await scan(page, 'TBV0100214');
  await waitText(page, 'Added Ivory Chikankari Lehenga as a rental');
  ok('scan with nothing focused adds the item (global capture)', (await text(page)).includes('Choose dates'));
  ok('search field is left empty after a scan', await page.$eval('[data-scan-input]', (e) => e.value === ''));
  // F4: first blocker is the dates, so it opens the picker.
  await page.keyboard.press('F4');
  await page.waitForSelector('[role="dialog"] [data-day]', { timeout: 8000 });
  await sleep(600);
  ok('F4 with undated rental opens the date picker', true);
  // Keyboard into the grid.
  for (let i = 0; i < 6 && !(await page.evaluate(() => document.activeElement?.hasAttribute('data-day'))); i++) await page.keyboard.press('Tab');
  const startDay = await page.evaluate(() => document.activeElement?.getAttribute('data-day'));
  ok('Tab reaches the day grid', !!startDay, startDay ?? (await activeDesc(page)));
  // Step forward to the first free day at least 20 days out (the seed books some items sooner), then pick a 3-day range.
  for (let i = 0; i < 120; i++) {
    await page.keyboard.press('ArrowRight');
    await sleep(30);
    const label = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
    if (i >= 19 && !/booked|cleaning|not available|unavailable/.test(label)) break;
  }
  await page.keyboard.press('Enter');
  await sleep(100);
  for (let i = 0; i < 2; i++) { await page.keyboard.press('ArrowRight'); await sleep(30); }
  await page.keyboard.press('Enter');
  await sleep(200);
  await shot(page, 'pos-dates');
  // Tab to "Use these dates".
  for (let i = 0; i < 12; i++) {
    const label = await page.evaluate(() => document.activeElement?.textContent ?? '');
    if (label.includes('Use these dates')) break;
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 5000 });
  await sleep(300);
  ok('scan field refocuses after the dialog closes', await page.evaluate(() => document.activeElement?.hasAttribute('data-scan-input')));
  await waitText(page, 'Available');
  ok('line shows Available after dates', (await text(page)).match(/3 days/));
  // Second item: a quantity item scanned while the field is focused.
  await scan(page, 'TBV0100284');
  await waitText(page, 'Added Temple Jhumkas');
  ok('new rental line copies the earlier dates', (await page.$$eval('article', (as) => as.filter((a) => a.innerText.includes('3 days')).length)) === 2);
  // F3 customer: type a phone number, pick with keyboard.
  await page.keyboard.press('F3');
  await sleep(150);
  ok('F3 focuses customer search', await page.evaluate(() => document.activeElement?.id === 'pos-customer'));
  await page.keyboard.type('98201', { delay: 30 });
  await page.waitForSelector('[role="option"]', { timeout: 8000 });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await sleep(300);
  const t1 = await text(page);
  ok('customer chosen by phone', t1.includes('Change') && /\+91 98201/.test(t1));
  // F4: next blocker is the terms checkbox.
  await page.keyboard.press('F4');
  await sleep(150);
  ok('F4 moves to the terms checkbox', await page.evaluate(() => document.activeElement?.id === 'pos-terms'));
  await page.keyboard.press('Space');
  await sleep(200);
  ok('deposit shown apart from the total', (await text(page)).includes('Security deposit') && (await text(page)).includes('Collected at pickup'));
  await shot(page, 'pos-ready');
  await page.keyboard.press('F4');
  await waitText(page, 'Booking confirmed', 10000);
  await waitText(page, 'Print receipt', 10000); // the booking loads after the order
  const t2 = await text(page);
  const booking = t2.match(/BK-\d{4}-\d{6}/)?.[0];
  ok('rental checkout completes (keyboard + scanner only)', !!booking, booking ?? t2.slice(0, 900).replace(/\n/g, ' | '));
  ok('full rent paid: the booking has a receipt, no sale invoice', /Receipt\s*RCP-\d{4}-\d{6}/.test(t2) && !/TBV-\d{4}-\d{6}/.test(t2), t2.match(/Receipt\s*\S+/)?.[0]);
  ok('confirmation shows print, email and new sale', ['Print receipt', 'Email receipt', 'New sale'].every((s) => t2.includes(s)));
  ok('receipt preview uses the Phase 9 placeholder', /rental receipt/i.test(t2) && t2.includes('Template placeholder'));
  await shot(page, 'pos-confirmation');
  // Scanning on the confirmation starts the next sale.
  await scan(page, 'TBV0100354');
  await waitText(page, 'Added Zardozi Potli Bag');
  ok('a scan on the confirmation starts a new sale with that item', !(await text(page)).includes('Booking confirmed'));

  /* ---------- 2. Sale with cash change, split payment ---------- */
  await page.click('#pos-pay-amount');
  ok('sale-only cart: no rental terms or deposit', !(await text(page)).includes('rental terms'));
  const cashBtn = await page.$('[role="radio"][data-value="Cash"]');
  await cashBtn.click();
  const received = await page.$('input[aria-label="Cash received"]');
  await received.click();
  await received.type('5000');
  await sleep(200);
  ok('cash shows change due', /Change due: ₹2,800/.test(await text(page)), (await text(page)).match(/Change due: [^\n]+/)?.[0]);
  await page.keyboard.press('F4');
  await waitText(page, 'Sale complete', 10000);
  ok('cash sale completes', true);
  await page.click('button ::-p-text(New sale)');
  await sleep(300);

  /* ---------- 2b. Mixed cart: a sale bill and a rental booking, each with its own payment (D-191) ---------- */
  const injectDates = (offset) =>
    page.evaluate((offset) => {
      const k = 'tbv-pos-cart';
      const s = JSON.parse(localStorage.getItem(k));
      const d = new Date(); const iso = (n) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + n)).toISOString().slice(0, 10);
      s.state.lines = s.state.lines.map((l) => (l.mode === 'rental' ? { ...l, startDate: iso(offset), endDate: iso(offset + 2) } : l));
      localStorage.setItem(k, JSON.stringify(s));
      window.dispatchEvent(new StorageEvent('storage', { key: k }));
    }, offset);
  const mixedCart = async (offset) => {
    await blur(page);
    await scan(page, 'TBV0100214'); // Ivory lehenga, a rental
    await waitText(page, 'Added Ivory Chikankari Lehenga');
    await scan(page, 'TBV0100354'); // Potli bag, for sale
    await waitText(page, 'Added Zardozi Potli Bag');
    await injectDates(offset);
    await waitText(page, 'Available', 8000);
    await page.keyboard.press('F3');
    await sleep(150);
    await page.keyboard.type('98201', { delay: 30 });
    await page.waitForSelector('[role="option"]', { timeout: 8000 });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await sleep(300);
    await page.click('#pos-terms');
    await sleep(200);
  };
  await mixedCart(200);
  const m1 = await text(page);
  ok('mixed cart: two sections, a sale bill and a rental booking', m1.includes('Sale bill') && m1.includes('Rental booking') && m1.includes('Paid in full now, on its own invoice.'));
  ok('mixed cart: each bill has its own amount field', Boolean(await page.$('#pos-pay-amount')) && Boolean(await page.$('#pos-rental-amount')));
  ok('mixed cart: full rent by default, nothing left to pay', /Balance due by return\s*₹0/.test(m1), m1.match(/Balance due [^\n]*\n?[^\n]*/)?.[0]);
  await page.click('[role="radio"][data-value="advance"]');
  await page.waitForSelector('#pos-advance');
  await page.click('#pos-advance');
  await page.keyboard.type('5000');
  await sleep(300);
  const m2 = await text(page);
  ok('advance: the rental takes only the advance now', /Rental, paying now\s*₹5,000/.test(m2), m2.match(/Rental, paying now[^\n]*\n?[^\n]*/)?.[0]);
  ok('advance: the balance is due by return', /Balance due by return\s*₹[1-9]/.test(m2));
  const label = await page.$eval('button[aria-keyshortcuts="F4"]', (b) => b.textContent ?? '');
  ok('the button names both amounts', /Complete · sale ₹[\d,.]+ · rental ₹5,000/.test(label), label);
  await shot(page, 'pos-mixed');
  await page.keyboard.press('F4');
  await waitText(page, 'Sale complete, booking confirmed', 10000);
  await waitText(page, 'Print receipt', 10000);
  const m3 = await text(page);
  ok('two bills: a sale invoice and a booking with its receipt', /Sale invoice\s*TBV-\d{4}-\d{6}/.test(m3) && /Booking\s*BK-\d{4}-\d{6}/.test(m3) && /Receipt\s*RCP-\d{4}-\d{6}/.test(m3), m3.slice(0, 900).replace(/\n/g, ' | '));
  ok('each bill prints on its own', ['Print invoice', 'Print receipt', 'Email invoice', 'Email receipt'].every((s) => m3.includes(s)));
  ok('the preview switches between the two documents', Boolean(await page.$('[role="radiogroup"][aria-label="Document to preview"]')));
  ok('the rental card says the balance is due by return', /due by return/.test(m3));
  await page.click('button ::-p-text(New sale)');
  await sleep(300);

  // Nothing now on the rental: only the sale is paid; the booking gets a slip, not a bill.
  await mixedCart(210);
  await page.click('[role="radio"][data-value="later"]');
  await sleep(200);
  ok('nothing now: no rental payment, a booking slip', (await text(page)).includes('booking slip, not a bill') && !(await page.$('#pos-rental-amount')));
  const later = await page.$eval('button[aria-keyshortcuts="F4"]', (b) => b.textContent ?? '');
  ok('nothing now: the button says the rental is only reserved', /Complete · sale ₹[\d,.]+ · reserve rental/.test(later), later);
  await page.keyboard.press('F4');
  await waitText(page, 'Sale complete, booking confirmed', 10000);
  await waitText(page, 'Print booking slip', 10000);
  const m4 = await text(page);
  ok('nothing now: no receipt, a booking slip to print', m4.includes('Nothing paid yet · booking slip') && m4.includes('Print booking slip') && !/RCP-\d{4}-\d{6}/.test(m4));
  await page.click('button ::-p-text(New sale)');
  await sleep(300);

  /* ---------- 3. Double booking blocked ---------- */
  await blur(page);
  await scan(page, 'TBV0100277'); // Polki, booked out for a month
  await waitText(page, 'Added Polki Choker Set');
  // Give it dates inside the booked month via "apply" path: set them in the store like a stale cart would.
  await page.keyboard.press('F4');
  await page.waitForSelector('[role="dialog"] [data-day]');
  await sleep(500);
  const disabledDays = await page.$$eval('[role="dialog"] [data-day][aria-disabled="true"]', (b) => b.length);
  ok('picker greys out the booked month', disabledDays > 20, `${disabledDays} days`);
  ok('picker shows the legend', (await text(page)).includes('Cleaning') && (await text(page)).includes('Booked'));
  await page.keyboard.press('Escape');
  await sleep(300);
  // Force dates over the booked window (e.g. dates applied from another line), to see the conflict state.
  await page.evaluate(() => {
    const k = 'tbv-pos-cart';
    const s = JSON.parse(localStorage.getItem(k));
    const d = new Date(); const iso = (n) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + n)).toISOString().slice(0, 10);
    s.state.lines = s.state.lines.map((l) => ({ ...l, startDate: iso(4), endDate: iso(6) }));
    localStorage.setItem(k, JSON.stringify(s));
    window.dispatchEvent(new StorageEvent('storage', { key: k }));
  });
  await waitText(page, 'Unavailable for these dates', 8000);
  const t3 = await text(page);
  ok('conflicting line shows the booked window', /Booked: .+ – .+/.test(t3) || /Out with a customer/.test(t3));
  ok('conflicting line offers the next free start', /Next free: /.test(t3), t3.match(/Next free: [^\n]+/)?.[0]);
  ok('checkout disabled while a line is unavailable', await page.$eval('button[aria-keyshortcuts="F4"]', (b) => b.disabled));
  await shot(page, 'pos-conflict');
  await page.click('button ::-p-text(Next free)');
  await waitText(page, 'Available', 8000);
  ok('taking the next free dates clears the conflict', !(await text(page)).includes('Unavailable for these dates'));

  /* ---------- 4. Unknown barcode ---------- */
  await blur(page);
  await scan(page, 'TBV9999999');
  await waitText(page, 'Unknown barcode');
  ok('unknown barcode shows the scanned code', (await text(page)).includes('TBV9999999'));
  await shot(page, 'pos-unknown');

  /* ---------- 5. Typing in another text field is never hijacked ---------- */
  const before = await page.$$eval('article', (a) => a.length);
  await page.keyboard.press('F3');
  await sleep(150);
  await scan(page, 'TBV0100256');
  await sleep(600);
  ok('a scan into the customer field stays there', (await page.$$eval('article', (a) => a.length)) === before && (await page.$eval('#pos-customer', (e) => e.value)) === 'TBV0100256');
  ok('scanner shows paused while another field has focus', (await text(page)).includes('Scanner paused'));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await sleep(200);

  /* ---------- 6. Refresh keeps the cart; hold and resume ---------- */
  const linesBefore = await page.$$eval('article', (a) => a.length);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('article');
  ok('refresh keeps the cart', (await page.$$eval('article', (a) => a.length)) === linesBefore);
  await page.keyboard.press('F7');
  await sleep(300);
  ok('F7 holds the cart', (await text(page)).includes('Scan or search to start'));
  // Click the button itself: the text selector can land on its screen-reader-only label.
  await page.$$eval('header button', (bs) => bs.find((b) => b.textContent?.includes('Held carts'))?.click());
  await page.waitForSelector('[role="dialog"] button ::-p-text(Resume)');
  await page.click('[role="dialog"] button ::-p-text(Resume)');
  await sleep(500);
  ok('resume brings the held cart back', (await page.$$eval('article', (a) => a.length)) === linesBefore);

  /* ---------- 7. Remove line with F8, undo ---------- */
  await page.keyboard.press('F8');
  await sleep(400);
  ok('F8 removes the active line', (await page.$$eval('article', (a) => a.length)) === linesBefore - 1);
  await page.click('button ::-p-text(Undo)');
  await sleep(400);
  ok('Undo restores it', (await page.$$eval('article', (a) => a.length)) === linesBefore);

  /* ---------- 8. Shortcut sheet, discount permission ---------- */
  await page.keyboard.press('F1');
  await page.waitForSelector('[role="dialog"]');
  ok('F1 opens the shortcut sheet', (await text(page)).includes('Keyboard shortcuts') && (await text(page)).includes('Kiosk lists'));
  await page.keyboard.press('Escape');
  await sleep(300);
  ok('staff (0% limit) cannot open discount', await discountDisabled(page));

  /* ---------- 9. Wishlist ---------- */
  await page.keyboard.down('Shift');
  await page.keyboard.press('F8');
  await page.keyboard.up('Shift');
  await page.waitForSelector('[role="alertdialog"], [role="dialog"]');
  await page.click('button ::-p-text(Clear the cart)');
  await sleep(300);
  // F9 opens the kiosk queue (D-186): first sent, first served (D-188).
  await page.keyboard.press('F9');
  await waitText(page, 'First sent, first served');
  await waitText(page, 'Ananya Iyer');
  const q9 = await page.$eval('[role="dialog"]', (d) => d.innerText);
  ok('queue lists kiosk lists in send order, the first marked Next', q9.indexOf('Aditi Rao') < q9.indexOf('Ananya Iyer') && /Aditi Rao\s*Next/.test(q9));
  ok('a later list warns about a piece an earlier list asked for first', /Cathedral Veil, Ivory Tulle: Aditi Rao \(#1\) asked first/.test(q9));
  await page.type('[role="dialog"] footer input', 'TKN8WS');
  await page.keyboard.press('Enter');
  await waitText(page, 'already opened this list');
  ok('claimed wishlist shows who loaded it (E14)', true);
  await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] li')].find((li) => li.textContent.includes('Ananya Iyer'))?.querySelector('button')?.click());
  await waitText(page, 'asked for this first');
  ok('opening it asks to confirm the earlier claim', true);
  await shot(page, 'pos-wishlist');
  await page.click('button ::-p-text(Open Ananya’s list anyway)');
  await waitText(page, 'pieces on the counter');
  await sleep(600);
  const c9 = await text(page);
  ok('available items land in the cart, unavailable ones left out (E12)', (await page.$$eval('article', (a) => a.length)) === 4 && c9.includes('Wishlist K7M2QX') && c9.includes('2 not added'));
  ok('a new number offers one-tap "Add as new customer"', c9.includes('From the kiosk:') && c9.includes('Add as new customer'));

  /* ---------- 10. Offline ---------- */
  // Looked-up products are cached for the tab (the reload above cleared it), so look one up first.
  await blur(page);
  await scan(page, 'TBV0100361');
  await waitText(page, 'Added Gold Zari Juttis');
  await page.setOfflineMode(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await sleep(400);
  const t10 = await text(page);
  ok('offline banner and checkout disabled', t10.includes('You’re offline') && (await page.$eval('button[aria-keyshortcuts="F4"]', (b) => b.disabled)));
  await blur(page);
  await scan(page, 'TBV0100361'); // looked up just before going offline
  await sleep(400);
  ok('offline scan of a known item still adds it', (await text(page)).includes('Gold Zari Juttis: one more added'));
  await scan(page, 'TBV0100375');
  await sleep(400);
  ok('offline scan of an unseen item explains why not', (await text(page)).includes('hasn’t been scanned on this terminal'));
  await shot(page, 'pos-offline');
  await page.setOfflineMode(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.close();
}

/* ---------- 11. Losing a race to another terminal (E1) ---------- */
{
  const page = await newPage();
  await login(page, 'owner@bridalvault.test');
  await openRegister(page, '?scenario=conflict');
  await clearStorage(page);
  await openRegister(page, '?scenario=conflict');
  await blur(page);
  await scan(page, 'TBV0100228'); // blush lehenga
  await waitText(page, 'Added Blush Pink');
  await page.evaluate(() => {
    const k = 'tbv-pos-cart';
    const s = JSON.parse(localStorage.getItem(k));
    const d = new Date(); const iso = (n) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + n)).toISOString().slice(0, 10);
    s.state.lines = s.state.lines.map((l) => ({ ...l, startDate: iso(40), endDate: iso(42) }));
    s.state.customer = { id: '6604b0000000000000000003', name: 'Riya Malhotra', phone: '+91 98190 44521' };
    localStorage.setItem(k, JSON.stringify(s));
    window.dispatchEvent(new StorageEvent('storage', { key: k }));
  });
  await waitText(page, 'Available');
  await page.click('#pos-terms');
  ok('admin can open the discount', !(await discountDisabled(page)));
  await page.keyboard.press('F6');
  await page.waitForSelector('[role="dialog"] input');
  await page.keyboard.type('10');
  await page.keyboard.press('Enter');
  await sleep(300);
  ok('10% discount applied', /−₹2,600/.test(await text(page)), (await text(page)).match(/−₹[\d,]+/)?.[0]);
  await page.keyboard.press('F4');
  await waitText(page, 'No longer available', 10000);
  ok('checkout that loses the race is refused (BOOKING_CONFLICT)', true);
  await waitText(page, 'Unavailable for these dates', 8000);
  ok('the losing line is flagged and the cart is kept', (await page.$$eval('article', (a) => a.length)) === 1);
  await shot(page, 'pos-race');
  await page.close();
}

/* ---------- 12. Tablet landscape layout ---------- */
{
  const page = await newPage();
  await page.setViewport({ width: 1024, height: 768 });
  await login(page, 'staff@bridalvault.test');
  await openRegister(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  ok('no horizontal scroll at 1024 × 768', !overflow);
  const btn = await page.$eval('button[aria-keyshortcuts="F4"]', (b) => { const r = b.getBoundingClientRect(); return r.bottom <= window.innerHeight && r.height >= 40; });
  ok('checkout button visible and ≥ 40 px at 1024 × 768', btn);
  await shot(page, 'pos-tablet');
  await page.close();
}

await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (consoleProblems.length) console.log(`Console problems (${consoleProblems.length}):\n  ${[...new Set(consoleProblems)].join('\n  ')}`);
else console.log('Console: 0 errors or warnings');
process.exit(failed.length ? 1 : 0);
