/*
 * Checks the cart availability check (src/services/mock/availability.ts checkCart, used by
 * POST /api/availability/check and by checkout) against the hard rule in CLAUDE.md:
 *   a rental line blocks [startDate, endDate + bufferDays]; it may only be booked when every day
 *   of that window keeps Σ qty of blocking windows (reserved, picked_up, returned; overdue items
 *   until today + buffer) ≤ usable stock; a sale needs units no booking from today counts on.
 * Random carts over the mock seed; brute force on one side, checkCart on the other. Also checks
 * pricing invariants (src/lib/pricing.ts), and the mock checkout handler on mixed carts: two
 * orders with their own numbers, receipts only when the rental took money (D-191 to D-194).
 * Exits 1 on any mismatch.
 * Run: npm run check:checkout
 */
import { BLOCKING_STATUSES } from '../src/lib/booking-status';
import { addDays, eachDay } from '../src/lib/day';
import { allocate, allocatePayments, priceCart, taxOn } from '../src/lib/pricing';
import { checkCart, effectiveWindow, type CartCheckLine, type CartCheckProduct } from '../src/services/mock/availability';
import { buildSeed } from '../src/services/mock/fixtures';
import { MOCK_SESSION_COOKIE, encodeSession } from '../src/lib/auth/mock-cookie';
import { isApiError } from '../src/services/errors';

const problems: string[] = [];
const fail = (msg: string) => problems.length < 30 && problems.push(msg);

const db = buildSeed(new Date());
const { today } = db;
const products = new Map<string, CartCheckProduct>(
  db.products.map((p) => [p.id, { id: p.id, status: p.status, rentable: p.rentable, sellable: p.sellable, usableQty: p.usableQty, bufferDays: p.bufferDays ?? db.settings.rental.defaultBufferDays }])
);

/** Units held on `day` by existing bookings plus accepted cart lines. */
function heldOn(productId: string, day: string, accepted: CartCheckLine[]) {
  let n = 0;
  for (const b of db.bookings) {
    if (!BLOCKING_STATUSES.includes(b.status)) continue;
    for (const l of b.lines) {
      if (l.productId !== productId) continue;
      const w = effectiveWindow(l, b.status, today);
      if (w.blockedFrom <= day && w.blockedUntil >= day) n += l.qty;
    }
  }
  for (const l of accepted) {
    if (l.productId !== productId) continue;
    if (l.type === 'sale') n += l.qty;
    else if (l.startDate <= day && addDays(l.endDate, products.get(productId)!.bufferDays) >= day) n += l.qty;
  }
  return n;
}

/** Brute force: does adding `line` after `accepted` keep every day within stock? */
function fits(line: CartCheckLine, accepted: CartCheckLine[]) {
  const p = products.get(line.productId)!;
  if (p.status !== 'active' || p.usableQty < 1 || (line.type === 'rental' ? !p.rentable : !p.sellable)) return false;
  const horizon = addDays(today, 500);
  const days = line.type === 'rental' ? eachDay(line.startDate, addDays(line.endDate, p.bufferDays)) : eachDay(today, horizon);
  return days.every((d) => heldOn(p.id, d, accepted) + line.qty <= p.usableQty);
}

let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)]!;
const ids = [...products.keys()];
let lines = 0;
let carts = 0;
let unavailable = 0;
let nextChecked = 0;

for (let c = 0; c < 3000; c++) {
  const cart: CartCheckLine[] = [];
  const size = 1 + Math.floor(rand() * 4);
  for (let i = 0; i < size; i++) {
    const id = pick(ids);
    const qty = 1 + Math.floor(rand() * 3);
    if (rand() < 0.75) {
      const start = addDays(today, Math.floor(rand() * 45) - 2);
      cart.push({ type: 'rental', productId: id, qty, startDate: start, endDate: addDays(start, Math.floor(rand() * 6)) });
    } else cart.push({ type: 'sale', productId: id, qty });
  }
  carts += 1;
  const result = checkCart(cart, products, db.bookings, today);
  const accepted: CartCheckLine[] = [];
  cart.forEach((line, i) => {
    lines += 1;
    const r = result.lines[i]!;
    const expected = fits(line, accepted);
    const got = r.status === 'available' || r.status === 'last_one';
    if (expected !== got) fail(`cart ${c} line ${i} (${line.type} ${line.productId} ×${line.qty}${line.type === 'rental' ? ` ${line.startDate}…${line.endDate}` : ''}): brute force ${expected ? 'fits' : 'does not fit'}, checkCart says ${r.status}`);
    if (got) accepted.push(line);
    else unavailable += 1;
    // The suggested next start must really be free for the same length and quantity.
    if (!got && line.type === 'rental' && r.nextAvailableStart) {
      nextChecked += 1;
      const len = eachDay(line.startDate, line.endDate).length - 1;
      const moved = { ...line, startDate: r.nextAvailableStart, endDate: addDays(r.nextAvailableStart, len) };
      if (!fits(moved, accepted)) fail(`cart ${c} line ${i}: next start ${r.nextAvailableStart} is not free`);
      if (r.nextAvailableStart <= line.startDate) fail(`cart ${c} line ${i}: next start ${r.nextAvailableStart} is not after ${line.startDate}`);
    }
  });
  if (result.ok !== cart.every((_, i) => ['available', 'last_one'].includes(result.lines[i]!.status))) fail(`cart ${c}: ok flag disagrees with its lines`);
}

// Accepted carts never exceed stock on any day: the invariant from booking-state-machine §6.1.
{
  const polki = db.products.find((p) => p.name === 'Polki Choker Set')!;
  const r = checkCart([{ type: 'rental', productId: polki.id, qty: 1, startDate: addDays(today, 3), endDate: addDays(today, 5) }], products, db.bookings, today);
  if (r.lines[0]!.status !== 'unavailable' || !r.lines[0]!.nextAvailableStart || r.lines[0]!.conflicts.length === 0) fail('Polki (booked out for a month) should be unavailable with conflicts and a next start');
  // Two lines for the last unit: the second is flagged and points at the first.
  const ruby = db.products.find((p) => p.name === 'Ivory Chikankari Lehenga')!;
  const far = addDays(today, 200);
  const two = checkCart([{ type: 'rental', productId: ruby.id, qty: 1, startDate: far, endDate: addDays(far, 2) }, { type: 'rental', productId: ruby.id, qty: 1, startDate: addDays(far, 3), endDate: addDays(far, 4) }], products, db.bookings, today);
  if (two.lines[0]!.status !== 'available' || two.lines[1]!.status !== 'unavailable' || two.lines[1]!.conflicts[0]?.kind !== 'cart') fail('Second line inside the first line’s cleaning buffer should conflict with the cart');
  // The brief's example: a 5-day rental blocks 7 days (2-day buffer).
  const five = checkCart([{ type: 'rental', productId: ruby.id, qty: 1, startDate: far, endDate: addDays(far, 4) }], products, db.bookings, today);
  if (eachDay(five.lines[0]!.blockedFrom!, five.lines[0]!.blockedUntil!).length !== 7) fail('5-day rental should block 7 days');
}

/* Pricing invariants. */
for (let i = 0; i < 2000; i++) {
  const total = Math.floor(rand() * 1_000_000);
  const weights = Array.from({ length: 1 + Math.floor(rand() * 5) }, () => Math.floor(rand() * 500_000));
  const parts = allocate(total, weights);
  const sum = parts.reduce((n, v) => n + v, 0);
  if (weights.some((w) => w > 0) && sum !== total) fail(`allocate(${total}) sums to ${sum}`);
  if (parts.some((v) => !Number.isInteger(v) || v < 0)) fail('allocate produced a non-integer or negative share');
  const inc = taxOn(total, 1800, 'inclusive');
  if (inc.total !== total || inc.tax < 0 || inc.tax > total) fail(`inclusive tax wrong on ${total}`);
}
{
  const s = db.settings;
  const lehenga = db.products.find((p) => p.name === 'Ruby Zardozi Bridal Lehenga')!;
  const gown = db.products.find((p) => p.name === 'Midnight Sequin Cocktail Gown')!;
  const bag = db.products.find((p) => p.name === 'Zardozi Potli Bag')!;
  const t = priceCart(
    [
      { type: 'rental', qty: 1, startDate: today, endDate: addDays(today, 2), product: lehenga },
      { type: 'rental', qty: 1, startDate: today, endDate: addDays(today, 2), product: gown },
      { type: 'sale', qty: 2, product: bag },
    ],
    s,
    { type: 'percent', value: 1000 }
  );
  if (t.lines[1]!.gross !== gown.rentalPrice! * 3) fail('per-day rental should multiply by rental days');
  if (t.discount !== Math.round(t.subtotal / 10)) fail('10% discount wrong');
  if (t.total !== t.subtotal - t.discount) fail('inclusive tax must not change the total');
  if (t.depositDue !== lehenga.depositAmount! + gown.depositAmount!) fail('deposit should be the products’ own deposits, untaxed');
  if (t.minPayNow !== t.saleTotal) fail('with minAdvanceBp 0, only the sale is due now');
  const pays = allocatePayments([{ method: 'Cash', amount: t.saleTotal + 100 }, { method: 'UPI', amount: 500 }], { sale: t.saleTotal, deposit: 0, rental: t.rentalTotal });
  if (pays.find((p) => p.kind === 'sale')?.amount !== t.saleTotal || pays.filter((p) => p.kind === 'rental').reduce((n, p) => n + p.amount, 0) !== 600) fail('payments should fill the sale first, then the rental');
}

/* Mixed carts through the mock handler (D-191): a sale order and a rental order, all or nothing. */
const cookie = { value: '' };
(globalThis as unknown as { document: { cookie: string } }).document = {
  get cookie() {
    return cookie.value;
  },
  set cookie(v: string) {
    cookie.value = v.split(';')[0]!;
  },
};

async function mixedCarts() {
  const { mockOrders } = await import('../src/services/mock/orders');
  const { mockDb } = await import('../src/services/mock/db');
  const { oid } = await import('../src/services/mock/fixtures');
  cookie.value = `${MOCK_SESSION_COOKIE}=${encodeSession({ user: { id: oid(1, 3), name: 'Priya Sharma', email: 'staff@bridalvault.test', role: 'staff' }, expires: new Date(Date.now() + 3_600_000).toISOString() })}`;
  const m = mockDb();
  const ivory = m.products.find((p) => p.name === 'Ivory Chikankari Lehenga')!;
  const bag = m.products.find((p) => p.name === 'Zardozi Potli Bag')!;
  const customerId = m.customers[0]!.id;
  let n = 0;
  const cart = (offset: number) => {
    const start = addDays(m.today, 200 + offset);
    const lines = [
      { type: 'sale' as const, productId: bag.id, qty: 1, discount: 0 },
      { type: 'rental' as const, productId: ivory.id, qty: 1, startDate: start, endDate: addDays(start, 2), discount: 0 },
    ];
    const t = priceCart([{ type: 'sale', qty: 1, product: bag }, { type: 'rental', qty: 1, startDate: start, endDate: addDays(start, 2), product: ivory }], m.settings);
    return { lines, t };
  };
  const order = (lines: ReturnType<typeof cart>['lines'], payments: { kind: 'sale' | 'rental' | 'deposit'; method: string; amount: number }[], key = `mixed-${++n}`) =>
    mockOrders.create({ customerId, lines, payments, termsAccepted: true, termsVersion: m.settings.terms.version }, { idempotencyKey: key });
  const refused = async (name: string, p: Promise<unknown>, code: string) => {
    try {
      await p;
      fail(`${name}: expected ${code}, it went through`);
    } catch (e) {
      if (!isApiError(e, code)) fail(`${name}: got ${isApiError(e) ? e.code : String(e)}, want ${code}`);
    }
  };

  // Full rent: two orders, each with its own number and payments; the rental's money makes a receipt.
  const full = cart(0);
  const invoiceBefore = m.settings.invoice.nextNumber;
  const ordersBefore = m.orders.length;
  const fullKey = 'mixed-full';
  const r = await order(full.lines, [{ kind: 'sale', method: 'Cash', amount: full.t.saleTotal }, { kind: 'rental', method: 'UPI', amount: full.t.rentalTotal }], fullKey);
  if (!r.sale || !r.rental) fail('a mixed cart should make a sale order and a rental order');
  else {
    if (!/^TBV-\d{4}-\d{6}$/.test(r.sale.invoiceNumber) || !/^BK-\d{4}-\d{6}$/.test(r.rental.bookingNumber)) fail(`numbers look wrong: ${r.sale.invoiceNumber} / ${r.rental.bookingNumber}`);
    if (m.settings.invoice.nextNumber !== invoiceBefore + 1) fail('the sale should take exactly one invoice number');
    if (m.orders.length !== ordersBefore + 2) fail('two orders should be stored');
    if (r.sale.order.kind !== 'sale' || r.sale.order.bookingIds.length || r.sale.order.totals.total !== full.t.saleTotal) fail('the sale order holds only the sale');
    if (r.rental.order.kind !== 'rental' || r.rental.order.saleLines.length || r.rental.order.number !== r.rental.bookingNumber) fail('the rental order holds only the booking, known by its booking number');
    if (r.sale.payments.some((p) => p.kind !== 'sale') || r.rental.payments.some((p) => p.kind === 'sale')) fail('each order keeps its own payments');
    if (!/^RCP-\d{4}-\d{6}$/.test(r.rental.receipt?.number ?? '') || r.rental.receipt?.total !== full.t.rentalTotal) fail('the rent paid should be on one receipt');
    if (r.sale.payments.some((p) => p.receiptNumber)) fail('sale payments are on the invoice, not a rental receipt');
    const replay = await order(full.lines, [{ kind: 'sale', method: 'Cash', amount: full.t.saleTotal }, { kind: 'rental', method: 'UPI', amount: full.t.rentalTotal }], fullKey);
    if (replay.sale?.invoiceNumber !== r.sale.invoiceNumber || replay.rental?.bookingNumber !== r.rental.bookingNumber || m.orders.length !== ordersBefore + 2) fail('a replay should return both orders with no new numbers');
  }

  // Nothing now on the rental: only the sale is paid, and the booking gets a slip, not a receipt.
  const later = cart(10);
  const receipts = m.receipts.length;
  const l = await order(later.lines, [{ kind: 'sale', method: 'Card', amount: later.t.saleTotal }]);
  if (l.rental?.receipt || m.receipts.length !== receipts || l.rental?.order.status !== 'open' || l.sale?.order.status !== 'paid') fail('nothing now: no receipt, the booking is unpaid and the sale is paid');

  // The sale bill is paid in full.
  const short = cart(20);
  await refused('a short sale payment', order(short.lines, [{ kind: 'sale', method: 'Cash', amount: short.t.saleTotal - 100 }, { kind: 'rental', method: 'Cash', amount: short.t.rentalTotal }]), 'VALIDATION_FAILED');
  if (m.orders.length !== ordersBefore + 4) fail('a refused checkout must store nothing');

  // A store minimum advance (OQ-14): below it is refused, at it is a receipt for the advance.
  m.settings.rental.minAdvanceBp = 2500;
  const min = Math.ceil((short.t.rentalTotal * 2500) / 10_000);
  await refused('an advance below the minimum', order(short.lines, [{ kind: 'sale', method: 'Cash', amount: short.t.saleTotal }, { kind: 'rental', method: 'Cash', amount: min - 1 }]), 'VALIDATION_FAILED');
  const adv = await order(short.lines, [{ kind: 'sale', method: 'Cash', amount: short.t.saleTotal }, { kind: 'rental', method: 'Cash', amount: min }]);
  if (adv.rental?.receipt?.total !== min || adv.rental.order.status !== 'partially_paid') fail('an advance should be on its receipt, leaving the booking part paid');
  m.settings.rental.minAdvanceBp = 0;
}

void mixedCarts().then(() => {
  console.log(`Checkout availability: ${carts} random carts, ${lines} lines (${unavailable} refused, ${nextChecked} next-start suggestions verified).`);
  if (problems.length) {
    console.error(`FAILED: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log('OK: every accepted line fits the overlap rule, every refused line really would overbook, pricing sums are exact, mixed carts make two orders with their own numbers and receipts.');
});
