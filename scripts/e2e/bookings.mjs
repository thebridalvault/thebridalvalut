// E2E checks for bookings and customers after the sale (Phase 7) against a running dev server in mock mode.
// Needs puppeteer (not a project dependency): npm i --no-save puppeteer
// Run: node scripts/e2e/bookings.mjs [base URL, default http://localhost:3000]
// The mock DB lives in the tab and a full load re-seeds it, so flows move between screens by clicking.
// Optional: CHROME_PATH=/path/to/chrome, SHOTS=dir to save screenshots.
import puppeteer from 'puppeteer';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:3000';
const SHOTS = process.env.SHOTS;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, defaultViewport: { width: 1440, height: 950 } });
const results = [];
const consoleProblems = [];
const knownMissing = new Set();
const ok = (name, cond, extra = '') => {
  results.push({ name, pass: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};
/* P-05 (/pos/orders) isn't built yet; production prefetches the POS nav link to it (known, see PROGRESS). */
const KNOWN_MISSING = ['/pos/orders'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

async function newPage() {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type()) && !/Download the React DevTools|Fast Refresh|HMR|\[mock\]/.test(m.text())) consoleProblems.push(`${m.type()}: ${m.text().slice(0, 300)}`);
  });
  page.on('pageerror', (e) => consoleProblems.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    const path = r.url().replace(BASE, '');
    if (r.status() >= 400 && !KNOWN_MISSING.some((p) => path.startsWith(p))) consoleProblems.push(`${r.status()} ${path}`);
    if (r.status() === 404 && KNOWN_MISSING.some((p) => path.startsWith(p))) knownMissing.add(path.split('?')[0]);
  });
  return page;
}
async function login(page, email) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0' });
  await page.type('input[type="email"]', email);
  await page.type('input[type="password"]', 'Ivory-Lace-2026');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 20000 });
}
const text = (page) => page.evaluate(() => document.body.innerText);
async function waitText(page, t, timeout = 10000) {
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, t).catch(async (e) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/fail-${t.replace(/\W+/g, '-').slice(0, 30)}.png` });
    throw e;
  });
}
const dialogText = (page) => page.evaluate(() => [...document.querySelectorAll('[role="dialog"],[role="alertdialog"]')].map((d) => d.innerText).join('\n'));
/** Clicks the first enabled button (or link) whose text contains `label`, optionally inside a dialog. */
async function click(page, label, { inDialog = false, role = 'button' } = {}) {
  const handle = await page.evaluateHandle(
    (label, inDialog, role) => {
      const root = inDialog ? document.querySelector('[role="dialog"],[role="alertdialog"]') : document;
      const sel = role === 'link' ? 'a' : 'button, [role="radio"], [role="tab"]';
      return [...(root?.querySelectorAll(sel) ?? [])].find((b) => b.textContent?.replace(/\s+/g, ' ').includes(label) && !b.disabled);
    },
    label,
    inDialog,
    role
  );
  const el = handle.asElement();
  if (!el) throw new Error(`No enabled ${role} "${label}"`);
  // A DOM click: a toast in the top-right corner can sit over the view switch.
  await el.evaluate((e) => e.click());
}
/** Waits until a button with this text exists and is enabled (actions wait for settings to load). */
const waitEnabled = (page, label, timeout = 10000) => page.waitForFunction((label) => [...document.querySelectorAll('button')].some((b) => b.textContent?.replace(/\s+/g, ' ').includes(label) && !b.disabled), { timeout }, label);
const buttonDisabled = (page, label) => page.evaluate((label) => [...document.querySelectorAll('button')].find((b) => b.textContent?.replace(/\s+/g, ' ').includes(label))?.disabled ?? null, label);
/** Empties a field the way a person would (headless selection shortcuts are unreliable). */
/** The input a visible label points at (FormField wires label htmlFor → id). */
const fieldByLabel = async (page, label) => (await page.evaluateHandle((label) => {
  const l = [...document.querySelectorAll('[role="dialog"] label, [role="alertdialog"] label')].find((x) => x.textContent.trim().startsWith(label));
  return l ? document.getElementById(l.htmlFor) : null;
}, label)).asElement();
async function clearField(page, el) {
  await el.focus();
  await page.keyboard.press('End');
  const n = await el.evaluate((e) => e.value.length);
  for (let i = 0; i < n; i++) await page.keyboard.press('Backspace');
}
async function search(page, value) {
  const input = await page.waitForSelector('main input[type="search"]', { timeout: 10000 });
  await clearField(page, input);
  if (value) await input.type(value);
  await sleep(600);
}
async function openRow(page, label) {
  await page.waitForFunction((l) => [...document.querySelectorAll('tbody tr')].some((r) => r.innerText.includes(l)), { timeout: 10000 }, label);
  await page.evaluate((l) => [...document.querySelectorAll('tbody tr')].find((r) => r.innerText.includes(l)).click(), label);
}

/* ---------- 1. Staff: reserved → picked up → returned → cleaned, on one booking ---------- */
{
  const page = await newPage();
  await login(page, 'staff@bridalvault.test');
  await page.goto(`${BASE}/admin/bookings`, { waitUntil: 'networkidle0' });
  const t = await text(page);
  ok('staff can open /admin/bookings (D-140)', page.url().includes('/admin/bookings') && !t.includes('This page is for admins'));
  ok('staff sidebar hides admin-only items', !(await page.evaluate(() => [...document.querySelectorAll('aside nav a')].some((a) => a.textContent.includes('Inventory') || a.textContent.includes('Settings')))));
  await page.waitForFunction(() => /Reserved\s*\d+/.test(document.querySelector('[role="tablist"]')?.textContent ?? ''), { timeout: 10000 });
  ok('status tabs show counts', /All\s*\d+/.test(await page.$eval('[role="tablist"]', (e) => e.textContent)));
  await click(page, 'Picked up', { role: 'button' });
  await sleep(500);
  ok('picked-up tab lists only picked-up bookings', await page.evaluate(() => [...document.querySelectorAll('tbody tr')].every((r) => r.innerText.includes('Picked up'))));
  await click(page, 'All');
  await search(page, 'Tanvi');
  await shot(page, 'bookings-list');
  await openRow(page, 'Tanvi');
  await page.waitForFunction(() => location.pathname.startsWith('/admin/bookings/'), { timeout: 10000 });
  await waitText(page, 'Mark picked up');
  ok('detail shows booking number, status and payment status', /BK-\d{4}-\d{6}/.test(await text(page)) && (await text(page)).includes('Reserved') && (await text(page)).includes('Balance due'));
  await shot(page, 'booking-reserved');

  await waitEnabled(page, 'Mark picked up');
  await click(page, 'Mark picked up');
  await waitText(page, 'ID check');
  await click(page, 'Confirm pickup', { inDialog: true });
  await sleep(200);
  ok('pickup without the ID check is stopped', (await dialogText(page)).includes('Check the customer’s photo ID'));
  await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] input[type="checkbox"]')][0].click());
  ok('pickup collects balance and deposit by default', /Confirm pickup · collect/.test(await dialogText(page)));
  await shot(page, 'pickup-dialog');
  await click(page, 'Confirm pickup', { inDialog: true });
  await waitText(page, 'Mark returned', 15000);
  ok('booking is picked up', (await text(page)).includes('Picked up') && (await text(page)).includes('Photo ID checked'));
  ok('pickup offers to print its receipt', await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => /^Print receipt RCP-\d{4}-\d{6}$/.test(b.textContent?.trim() ?? ''))));
  ok('the booking lists its receipts and a booking slip', /receipts[\s\S]*RCP-\d{4}-\d{6}/i.test(await text(page)) && (await text(page)).includes('Print booking slip'));

  await waitEnabled(page, 'Extend rental');
  await click(page, 'Extend rental');
  await waitText(page, 'Free until', 15000);
  ok('extension dry run shows the fee', /Extend to .* · fee/.test(await dialogText(page)));
  await click(page, '+7 days', { inDialog: true });
  await waitText(page, 'Free until', 15000);
  ok('7 more days are free for the maroon lehenga', (await dialogText(page)).includes('Free until'));
  await shot(page, 'extend-free');
  await click(page, 'Cancel', { inDialog: true });
  await sleep(400);

  await waitEnabled(page, 'Mark returned');
  await click(page, 'Mark returned');
  await waitText(page, 'Fees and deposit');
  ok('return shows the deposit calculator', (await dialogText(page)).includes('Suggested refund (deposit − fees − charges)'));
  const pickRadio = (label) => page.evaluate((label) => [...document.querySelectorAll('[role="dialog"] label')].find((l) => l.textContent.trim() === label)?.click(), label);
  await pickRadio('Needs repair');
  await sleep(200);
  ok('a not-good condition asks what’s wrong', (await dialogText(page)).includes('What’s wrong'));
  await pickRadio('Good');
  await sleep(200);
  await shot(page, 'return-dialog');
  await click(page, 'Confirm return', { inDialog: true });
  await waitText(page, 'Mark cleaned', 15000);
  ok('booking is returned (in cleaning)', (await text(page)).includes('In cleaning'));

  await waitEnabled(page, 'Mark cleaned');
  await click(page, 'Mark cleaned');
  await waitText(page, 'Mark as cleaned and ready?');
  ok('marking cleaned early explains the freed days', /frees \d+ cleaning days? early/.test(await dialogText(page)));
  await click(page, 'Mark cleaned', { inDialog: true });
  await sleep(300);
  ok('early clean needs a reason', (await dialogText(page)).includes('Say why the cleaning finished early'));
  await page.type('[role="dialog"] textarea, [role="alertdialog"] textarea', 'Steamed the same day');
  await click(page, 'Mark cleaned', { inDialog: true });
  await waitText(page, 'This booking is completed', 15000);
  const history = await page.evaluate(() => [...document.querySelectorAll('ol')].find((o) => o.innerText.includes('Booked'))?.innerText ?? '');
  ok('history: booked, picked up, returned, cleaned with who did it', ['Booked', 'Picked up', 'Returned', 'Marked cleaned', 'Priya Sharma'].every((w) => history.includes(w)), history.replace(/\n/g, ' | ').slice(0, 200));
  await shot(page, 'booking-completed');

  /* ---------- 1b. Rent left for the return (D-195): taken from the deposit first (D-196) ---------- */
  await click(page, 'Bookings', { role: 'link' });
  await page.waitForFunction(() => location.pathname === '/admin/bookings', { timeout: 10000 });
  await search(page, 'Fatima');
  await openRow(page, 'Fatima');
  await page.waitForFunction(() => location.pathname.startsWith('/admin/bookings/'), { timeout: 10000 });
  await waitEnabled(page, 'Mark returned');
  await click(page, 'Mark returned');
  await waitText(page, 'Fees and deposit');
  const fr = await dialogText(page);
  ok('return shows the rent still unpaid', fr.includes('Rent still unpaid') && fr.includes('Suggested refund (deposit − unpaid rent − fees − charges)'));
  await click(page, 'Confirm return', { inDialog: true });
  await waitText(page, 'In cleaning', 15000);
  ok('after the return nothing is owed', !/Balance due\s*₹[1-9]/.test(await text(page)) && (await text(page)).includes('paid from the deposit'));

  /* ---------- 2. Extending into a conflict is blocked with an explanation ---------- */
  await click(page, 'Bookings', { role: 'link' });
  await page.waitForFunction(() => location.pathname === '/admin/bookings', { timeout: 10000 });
  await search(page, 'Kritika');
  await page.waitForFunction(() => [...document.querySelectorAll('tbody tr')].some((r) => r.innerText.includes('Picked up') && r.innerText.includes('Kritika')), { timeout: 10000 });
  await page.evaluate(() => [...document.querySelectorAll('tbody tr')].find((r) => r.innerText.includes('Kritika') && r.innerText.includes('Picked up')).click());
  await waitText(page, 'Extend rental');
  await waitEnabled(page, 'Extend rental');
  await click(page, 'Extend rental');
  await waitText(page, 'can’t be extended', 15000);
  const conflict = await dialogText(page);
  ok('polki extension: blocked, says why and names the next booking', conflict.includes('is booked by') && conflict.includes('Ritu Chawla') && conflict.includes('cleaning days'), conflict.slice(0, 160));
  ok('polki extension: the confirm button is disabled', await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent.includes('Extend to'))?.disabled === true));
  await shot(page, 'extend-conflict');
  await click(page, 'Cancel', { inDialog: true });
  await sleep(300);
  ok('a picked-up booking’s cancel explains why it’s disabled', (await text(page)).includes('Process the return instead'));

  /* ---------- 3. Offline: actions disabled with the reason ---------- */
  await page.setOfflineMode(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await sleep(400);
  ok('offline: actions are disabled and say why', (await text(page)).includes('You’re offline. This needs a connection.'));
  await page.setOfflineMode(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await sleep(300);

  /* ---------- 4. Timeline and calendar views ---------- */
  await click(page, 'Bookings', { role: 'link' });
  await page.waitForFunction(() => location.pathname === '/admin/bookings', { timeout: 10000 });
  await search(page, '');
  await click(page, 'Timeline');
  await page.waitForSelector('[aria-label^="Booking timeline"]', { timeout: 15000 }).catch(async (e) => {
    await page.screenshot({ path: `${SHOTS ?? '.'}/timeline-fail.png` });
    throw e;
  });
  await sleep(500);
  const tl = await page.evaluate(() => {
    const r = document.querySelector('[aria-label^="Booking timeline"]');
    return { bars: r.querySelectorAll('a[href^="/admin/bookings/"]').length, clash: r.innerText.includes('Clash'), hatched: r.querySelectorAll('.pattern-cleaning').length };
  });
  ok('timeline draws bars with hatched cleaning buffers', tl.bars > 10 && tl.hatched > 5, JSON.stringify(tl));
  ok('timeline flags the late-return clash (E3)', tl.clash);
  ok('URL keeps the view', page.url().includes('view=timeline'));
  await shot(page, 'timeline');
  await click(page, 'Calendar');
  await waitText(page, 'Pickup (first day)', 15000);
  ok('month calendar lists pickups and returns', await page.evaluate(() => document.querySelectorAll('td a[href^="/admin/bookings/"]').length > 3));
  await shot(page, 'calendar-month');
  await click(page, 'Week');
  await waitText(page, 'PICKUPS', 15000);
  ok('week calendar lists pickups and returns per day', (await text(page)).toUpperCase().includes('RETURNS'));
  await shot(page, 'calendar-week');

  /* ---------- 5. Customers ---------- */
  await click(page, 'Customers', { role: 'link' });
  await page.waitForFunction(() => location.pathname === '/admin/customers', { timeout: 10000 });
  await search(page, 'Aditi');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 2, { timeout: 10000 }).catch(() => {});
  ok('search by name finds both Aditi records', (await page.$$('tbody tr')).length === 2);
  ok('list marks possible duplicates', (await text(page)).includes('Possible duplicate'));
  await search(page, '98201 23456');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1, { timeout: 10000 }).catch(() => {});
  ok('search by phone', (await page.$$('tbody tr')).length === 1);
  await openRow(page, 'Aditi Rao');
  await page.waitForFunction(() => location.pathname.startsWith('/admin/customers/'), { timeout: 10000 });
  await waitText(page, 'TOTAL SPEND');
  const prof = (await text(page)).toUpperCase();
  ok('profile: stats, upcoming, history, measurements, ID proofs, notes', ['TOTAL SPEND', 'UPCOMING', 'BOOKING HISTORY', 'MEASUREMENTS', 'ID PROOFS', 'NOTES'].every((w) => prof.includes(w)));
  ok('ID proofs say they are stored privately', prof.includes('STORED PRIVATELY'));
  await waitText(page, 'has the same email');
  ok('profile suggests the duplicate with the same email', true);
  await click(page, 'Review');
  await waitText(page, 'Review possible duplicate');
  ok('merge review is a stub: merge disabled with the reason', (await buttonDisabled(page, 'Merge into this customer')) === true && (await dialogText(page)).includes('Only an admin can merge'));
  await click(page, 'Not a duplicate', { inDialog: true });
  await sleep(300);
  await click(page, 'New measurements');
  await waitText(page, 'Measured on');
  await clearField(page, await fieldByLabel(page, 'Waist'));
  await page.keyboard.type('67.5');
  await click(page, 'Save measurements', { inDialog: true });
  await waitText(page, 'Measurements saved', 10000);
  ok('new measurements saved with the history kept', /History \(3\)/.test(await text(page)));
  const dir = mkdtempSync(join(tmpdir(), 'tbv-'));
  const file = join(dir, 'id.png');
  writeFileSync(file, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const before = await page.evaluate(() => document.body.innerText.match(/id\.png/g)?.length ?? 0);
  await (await page.$('input[type="file"]')).uploadFile(file);
  await waitText(page, 'ID proof added', 10000);
  ok('ID proof upload', (await page.evaluate(() => document.body.innerText.match(/id\.png/g)?.length ?? 0)) > before);
  ok('staff cannot remove ID proofs', await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.textContent.includes('Remove')).every((b) => b.disabled)));
  await shot(page, 'customer-profile');
  await page.close();
}

/* ---------- 6. Admin: timeline at scale (?scenario=bulk) ---------- */
{
  const page = await newPage();
  await login(page, 'owner@bridalvault.test');
  const t0 = Date.now();
  await page.goto(`${BASE}/admin/bookings?view=timeline&span=3m&scenario=bulk`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[aria-label^="Booking timeline"] [role="group"]', { timeout: 30000 });
  const loadMs = Date.now() - t0;
  await page.evaluate(() => [...document.querySelectorAll('label')].find((l) => l.textContent.includes('Only items with bookings'))?.click());
  await sleep(500);
  const stats = await page.evaluate(() => {
    const r = document.querySelector('[aria-label^="Booking timeline"]');
    return { rowsInDom: r.querySelectorAll('[role="group"]').length, barsInDom: r.querySelectorAll('a').length, live: document.querySelector('[aria-live="polite"]')?.textContent ?? '' };
  });
  const total = Number(/(\d+) items, (\d+) bookings/.exec(await page.evaluate(() => [...document.querySelectorAll('p.sr-only')].map((p) => p.textContent).join(' ')))?.[1] ?? 0);
  const bookingsTotal = Number(/(\d+) items, (\d+) bookings/.exec(await page.evaluate(() => [...document.querySelectorAll('p.sr-only')].map((p) => p.textContent).join(' ')))?.[2] ?? 0);
  ok('bulk timeline: hundreds of bookings, only visible rows in the DOM', total > 500 && bookingsTotal > 500 && stats.rowsInDom < 80, `${total} items, ${bookingsTotal} bookings, ${stats.rowsInDom} rows in DOM, first paint ${loadMs} ms`);
  // Scroll through the whole list, measuring frame gaps.
  const frames = await page.evaluate(async () => {
    const el = document.querySelector('[aria-label^="Booking timeline"]');
    const gaps = [];
    let last = performance.now();
    for (let i = 0; i < 120; i++) {
      el.scrollTop += el.scrollHeight / 120;
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now();
      gaps.push(now - last);
      last = now;
    }
    gaps.sort((a, b) => a - b);
    return { median: gaps[60], p95: gaps[114], max: gaps[119], rows: el.querySelectorAll('[role="group"]').length };
  });
  // The budget is for a production build; the dev build (unminified React with dev checks) gets more headroom.
  const dev = await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.textContent.includes('Dev states')));
  const budget = dev ? 80 : 50;
  ok(`bulk timeline scrolls smoothly (p95 frame < ${budget} ms, ${dev ? 'dev' : 'production'} build)`, frames.p95 < budget, `median ${frames.median.toFixed(1)} ms, p95 ${frames.p95.toFixed(1)} ms, max ${frames.max.toFixed(1)} ms, ${frames.rows} rows in DOM at the end`);
  await shot(page, 'timeline-bulk');
  await page.close();
}

/* ---------- 7. Admin: refunds and late-fee override are offered; staff limits aren't ---------- */
{
  const page = await newPage();
  await login(page, 'owner@bridalvault.test');
  await page.goto(`${BASE}/admin/bookings?q=Aditi&tab=picked_up`, { waitUntil: 'networkidle0' });
  await openRow(page, 'Aditi Rao');
  await waitEnabled(page, 'Mark returned');
  ok('late return collision banner on the booking (E3)', (await text(page)).includes('Still out, and a later booking needs it'));
  await waitEnabled(page, 'Mark returned');
  await click(page, 'Mark returned');
  await waitText(page, 'Fees and deposit');
  const d = await dialogText(page);
  ok('late fee worked out from settings (3 days × fee)', /3 days × ₹1,000\.00/.test(d), d.match(/\d+ days? × [^\n]+/)?.[0]);
  ok('admin can change or waive the late fee', d.includes('Change or waive the late fee'));
  // Change the refund: a reason is required.
  await clearField(page, await fieldByLabel(page, 'Deposit refunded now'));
  await page.keyboard.type('1000');
  await sleep(200);
  ok('adjusting the refund asks why', (await dialogText(page)).includes('Why is the refund different?'));
  await click(page, 'Cancel', { inDialog: true });
  await sleep(300);
  ok('admin sees Refund enabled', (await buttonDisabled(page, 'Refund')) === false);
  await page.close();
}

// A 404 for a known missing route also logs a console error; drop just those.
const problems = consoleProblems.filter((p) => !(knownMissing.size && /Failed to load resource: the server responded with a status of 404/.test(p)));
ok('no console errors or warnings', problems.length === 0, problems.slice(0, 5).join(' || '));
if (knownMissing.size) console.log(`note: known missing routes requested: ${[...knownMissing].join(', ')}`);
await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
