import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { GET as bookingsGet } from '@/app/api/bookings/route';
import { GET as countsGet } from '@/app/api/bookings/counts/route';
import { GET as bookingGet, PATCH as bookingPatch } from '@/app/api/bookings/[id]/route';
import { PATCH as datesPatch } from '@/app/api/bookings/[id]/dates/route';
import { POST as pickupPost } from '@/app/api/bookings/[id]/pickup/route';
import { POST as returnPost } from '@/app/api/bookings/[id]/return/route';
import { POST as extendPost } from '@/app/api/bookings/[id]/extend/route';
import { POST as cancelPost } from '@/app/api/bookings/[id]/cancel/route';
import { POST as completePost } from '@/app/api/bookings/[id]/complete/route';
import { GET as ordersGet, POST as ordersPost } from '@/app/api/orders/route';
import { POST as quotePost } from '@/app/api/orders/quote/route';
import { GET as orderGet } from '@/app/api/orders/[id]/route';
import { POST as paymentsPost } from '@/app/api/orders/[id]/payments/route';
import { POST as refundsPost } from '@/app/api/orders/[id]/refunds/route';
import { POST as voidPost } from '@/app/api/orders/[id]/void/route';
import { addDays, dayToDate, toStoreDay } from '@/lib/dates';
import { AuditLog } from '@/models/AuditLog';
import { Booking } from '@/models/Booking';
import { Category } from '@/models/Category';
import { Counter } from '@/models/Counter';
import { Customer } from '@/models/Customer';
import { IdempotencyRecord } from '@/models/IdempotencyRecord';
import { Order } from '@/models/Order';
import { Payment } from '@/models/Payment';
import { Product } from '@/models/Product';
import { StoreSettingsModel } from '@/models/StoreSettings';
import type { UserActor } from './actor';
import { TRANSITIONS, type TransitionAction } from './booking-transitions';
import { resetEnvCache } from './env';
import { can } from './permissions';
import { invalidateStoreSettings, SETTINGS_DEFAULTS } from './settings';
import { memoryStore, setObjectStore } from './storage';
import { startTestDb } from './test/mongo';
import { admin, read, request, staff, useTestSessions } from './test/requests';

/*
 * B5 definition of done: 50 parallel checkouts for a one-unit dress → exactly one booking and 49
 * clear "no longer available" refusals; a retried checkout (same Idempotency-Key) makes one
 * booking; client prices can't change what is charged; every illegal transition is refused. Plus
 * the payments ledger (append-only, the database validators, racing payments), returns and late
 * fees from settings, extend conflicts, cancel/refund permissions and step-up, lists and the quote.
 */

let db: Awaited<ReturnType<typeof startTestDb>>;
const TZ = 'Asia/Kolkata';
const LATE_FEE = 1_000;
const RENT = 10_000;
const today = () => toStoreDay(new Date(), TZ);
const steppedUp = (u: UserActor): UserActor => ({ ...u, stepUpAt: Date.now() });

before(async () => {
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.HASH_PEPPER = 'b5-test-pepper-'.padEnd(40, 'x');
  resetEnvCache();
  db = await startTestDb();
  useTestSessions();
});
after(async () => {
  setObjectStore(null);
  await db.stop();
  delete process.env.DATA_ENCRYPTION_KEY;
  delete process.env.HASH_PEPPER;
  resetEnvCache();
});
beforeEach(async () => {
  await db.reset();
  await StoreSettingsModel.create({
    ...SETTINGS_DEFAULTS,
    _id: 'store',
    timezone: TZ,
    rental: { ...SETTINGS_DEFAULTS.rental, lateFee: { type: 'per_day_flat', value: LATE_FEE, graceDays: 0 } },
    staffMaxDiscountPercent: 10,
  });
  invalidateStoreSettings();
  setObjectStore(memoryStore());
});

type Handler = (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;

function call(handler: Handler, path: string, opts: { method?: string; user?: UserActor; body?: unknown; params?: Record<string, string>; key?: string | null } = {}) {
  const method = opts.method ?? (opts.body === undefined ? 'GET' : 'POST');
  const headers: Record<string, string> = {};
  if (method !== 'GET' && opts.key !== null) headers['idempotency-key'] = opts.key ?? randomUUID();
  const req = request(path, { method, user: opts.user, body: opts.body, headers });
  return handler(req, { params: Promise.resolve(opts.params ?? {}) }).then(read);
}

let seq = 0;
async function makeProduct(over: Record<string, unknown> = {}) {
  seq += 1;
  const category = await Category.create({ name: `Cat ${seq}` });
  const stockQty = (over.stockQty as number | undefined) ?? 1;
  const p = await Product.create({
    name: `Dress ${seq}`,
    sku: `SKU-${seq}`,
    category: category._id,
    tracking: stockQty > 1 ? 'quantity' : 'unique',
    stockQty,
    usableQty: stockQty,
    sellable: true,
    rentable: true,
    salePrice: 50_000,
    rentalPrice: RENT,
    rentalPriceUnit: 'per_rental',
    bufferDays: 2,
    status: 'active',
    ...over,
  });
  return String(p._id);
}

async function makeCustomer(name = 'Aditi Rao') {
  return String((await Customer.create({ name }))._id);
}

const rental = (productId: string, startDate: string, endDate: string, qty = 1) => ({ type: 'rental' as const, productId, qty, startDate, endDate });
const cart = (customerId: string, lines: unknown[], over: Record<string, unknown> = {}) => ({ customerId, lines, payments: [], termsAccepted: true, ...over });

async function checkout(body: unknown, user: UserActor = staff, key?: string) {
  return call(ordersPost, '/api/orders', { method: 'POST', user, body, key });
}

/** A booking in `status`, on its own one-unit product, running today → today + 2. */
async function bookingIn(status: 'reserved' | 'picked_up' | 'returned' | 'completed' | 'cancelled') {
  const productId = await makeProduct();
  const customerId = await makeCustomer();
  const made = await checkout(cart(customerId, [rental(productId, today(), addDays(today(), 2))]));
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.rental.booking.id as string;
  const orderId = made.body.rental.order.id as string;
  const step = async (h: Handler, body: unknown, user: UserActor = staff) => {
    const r = await call(h, '/', { method: 'POST', user, params: { id }, body });
    assert.ok(r.status < 300, JSON.stringify(r.body));
  };
  if (status === 'cancelled') await step(cancelPost, { reason: 'customer_request' }, admin);
  if (['picked_up', 'returned', 'completed'].includes(status)) await step(pickupPost, { checklist: { idChecked: true } });
  if (['returned', 'completed'].includes(status)) await step(returnPost, { returnDate: today(), lines: [{ lineIndex: 0, condition: 'good' }] });
  if (status === 'completed') await step(completePost, { note: 'Cleaned the same day' });
  assert.equal((await Booking.findById(id).lean())!.status, status);
  return { id, orderId, productId, customerId };
}

/* ---------- definition of done ---------- */

describe('no double-booking under parallel checkouts', () => {
  test('50 parallel checkouts for one dress (stock 1): exactly one booking, 49 "no longer available"', async () => {
    const productId = await makeProduct();
    const customers = await Promise.all(Array.from({ length: 50 }, (_, i) => makeCustomer(`Bride ${i}`)));
    const start = addDays(today(), 7);
    const results = await Promise.all(customers.map((c) => checkout(cart(c, [rental(productId, start, addDays(start, 2))]))));

    const won = results.filter((r) => r.status === 201);
    const lost = results.filter((r) => r.status === 409);
    assert.equal(won.length, 1, `winners: ${results.map((r) => r.status).join(',')}`);
    assert.equal(lost.length, 49);
    for (const r of lost) {
      assert.equal(r.body.error.code, 'BOOKING_CONFLICT');
      assert.match(r.body.error.message, /no longer available/);
      assert.equal(r.body.error.details.lines[0].productId, productId);
    }
    assert.equal(await Booking.countDocuments({ 'lines.productId': productId }), 1);
    assert.equal(await Order.countDocuments(), 1);
    // Losers don't burn booking numbers (counters move inside the transaction).
    assert.equal((await Counter.findById(`booking:${today().slice(0, 4)}`).lean())!.seq, 1);
  });

  test('a quantity item with 2 units: 6 parallel checkouts → exactly 2 bookings', async () => {
    const productId = await makeProduct({ stockQty: 2 });
    const start = addDays(today(), 3);
    const results = await Promise.all(Array.from({ length: 6 }, async (_, i) => checkout(cart(await makeCustomer(`Guest ${i}`), [rental(productId, start, start)]))));
    assert.equal(results.filter((r) => r.status === 201).length, 2);
    assert.equal(results.filter((r) => r.status === 409 && r.body.error.code === 'BOOKING_CONFLICT').length, 4);
  });

  test('the buffer blocks too: a 5-day rental with 2 buffer days blocks 7 days; day 8 is free', async () => {
    const productId = await makeProduct();
    const start = addDays(today(), 10);
    assert.equal((await checkout(cart(await makeCustomer(), [rental(productId, start, addDays(start, 4))]))).status, 201);
    const b = await Booking.findOne({ 'lines.productId': productId }).lean();
    assert.equal(b!.lines[0]!.blockedUntil.toISOString(), dayToDate(addDays(start, 6)).toISOString());
    assert.equal((await checkout(cart(await makeCustomer('B'), [rental(productId, addDays(start, 6), addDays(start, 7))]))).status, 409);
    assert.equal((await checkout(cart(await makeCustomer('C'), [rental(productId, addDays(start, 7), addDays(start, 8))]))).status, 201);
  });
});

describe('idempotency: a retried checkout makes one booking', () => {
  test('same key, same body → the first answer again, byte for byte', async () => {
    const productId = await makeProduct();
    const body = cart(await makeCustomer(), [rental(productId, addDays(today(), 5), addDays(today(), 6))]);
    const key = randomUUID();
    const first = await checkout(body, staff, key);
    const again = await checkout(body, staff, key);
    assert.equal(first.status, 201);
    assert.equal(again.status, 201);
    assert.equal(again.headers.get('idempotent-replayed'), 'true');
    assert.deepEqual(again.body, first.body);
    assert.equal(await Booking.countDocuments(), 1);
  });

  test('a double tap (5 at once, one key) → one booking; the rest replay or say in progress', async () => {
    const productId = await makeProduct();
    const body = cart(await makeCustomer(), [rental(productId, addDays(today(), 5), addDays(today(), 6))]);
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 5 }, () => checkout(body, staff, key)));
    for (const r of results) assert.ok(r.status === 201 || (r.status === 409 && r.body.error.code === 'REQUEST_IN_PROGRESS'), JSON.stringify(r.body));
    assert.ok(results.some((r) => r.status === 201));
    assert.equal(await Booking.countDocuments(), 1);
    assert.equal(await Payment.countDocuments(), 0);
  });

  test('same key, different body → 409 IDEMPOTENCY_KEY_REUSED; no key → 400', async () => {
    const productId = await makeProduct();
    const customerId = await makeCustomer();
    const key = randomUUID();
    assert.equal((await checkout(cart(customerId, [rental(productId, addDays(today(), 5), addDays(today(), 6))]), staff, key)).status, 201);
    const other = await checkout(cart(customerId, [rental(productId, addDays(today(), 9), addDays(today(), 9))]), staff, key);
    assert.equal(other.body.error.code, 'IDEMPOTENCY_KEY_REUSED');
    const none = await call(ordersPost, '/', { method: 'POST', user: staff, body: cart(customerId, [rental(productId, addDays(today(), 20), addDays(today(), 20))]), key: null });
    assert.equal(none.status, 400);
    assert.deepEqual(none.body.error.details.issues[0].path, ['headers', 'idempotency-key']);
    assert.equal(await Booking.countDocuments(), 1);
  });

  test('a crash after commit (the stored answer lost): the re-run finds the order by its key', async () => {
    const productId = await makeProduct();
    const body = cart(await makeCustomer(), [rental(productId, addDays(today(), 5), addDays(today(), 6))], { payments: [{ kind: 'rental', method: 'Cash', amount: 4_000 }] });
    const key = randomUUID();
    const first = await checkout(body, staff, key);
    await IdempotencyRecord.deleteMany({});
    const rerun = await checkout(body, staff, key);
    assert.equal(rerun.status, 201);
    assert.equal(rerun.body.rental.order.id, first.body.rental.order.id);
    assert.equal(await Booking.countDocuments(), 1);
    assert.equal(await Payment.countDocuments(), 1);
  });

  test('a booking action replayed after a crash does not take the money twice', async () => {
    const { id, orderId } = await bookingIn('reserved');
    const key = randomUUID();
    const body = { orderId, amount: 3_000, method: 'Cash', kind: 'rental' };
    assert.equal((await call(paymentsPost, '/', { user: staff, params: { id: orderId }, body, key })).status, 200);
    await IdempotencyRecord.deleteMany({});
    const rerun = await call(paymentsPost, '/', { user: staff, params: { id: orderId }, body, key });
    assert.equal(rerun.status, 200);
    assert.equal(await Payment.countDocuments({ bookingId: id }), 1);
  });
});

describe('client prices are never trusted', () => {
  test('a price on a line is refused; totals sent at the top are ignored', async () => {
    const productId = await makeProduct();
    const customerId = await makeCustomer();
    const start = addDays(today(), 4);
    const priced = await checkout(cart(customerId, [{ ...rental(productId, start, start), unitPrice: 1 }]));
    assert.equal(priced.status, 400);
    assert.equal(priced.body.error.code, 'VALIDATION_FAILED');
    const tampered = await checkout({ ...cart(customerId, [rental(productId, start, start)]), totals: { total: 1, depositDue: 0 }, price: 1, lineTotal: 1 });
    assert.equal(tampered.status, 201);
    assert.equal(tampered.body.rental.order.totals.total, RENT);
    assert.equal(tampered.body.rental.booking.lines[0].unitPrice, RENT);
    assert.equal(tampered.body.rental.booking.balanceDue, RENT);
  });

  test('a discount over the staff cap is refused (and audited); within the cap or by an admin it is priced on the server', async () => {
    const customerId = await makeCustomer();
    const p1 = await makeProduct();
    const start = addDays(today(), 4);
    const over = await checkout(cart(customerId, [{ ...rental(p1, start, start), discount: 2_000 }]));
    assert.equal(over.status, 403);
    assert.equal(over.body.error.code, 'FORBIDDEN');
    assert.ok(await AuditLog.exists({ action: 'access.denied', entityId: 'orders:discount_any' }));
    const within = await checkout(cart(customerId, [{ ...rental(p1, start, start), discount: 1_000 }]));
    assert.equal(within.body.rental.order.totals.total, 9_000);
    const p2 = await makeProduct();
    const byAdmin = await checkout(cart(customerId, [{ ...rental(p2, start, start), discount: 2_000 }], { discountReason: 'Bridal party' }), admin);
    assert.equal(byAdmin.body.rental.order.totals.total, 8_000);
  });

  test('overpaying is refused; a sale must be paid in full; a later price change leaves the booking at its snapshot (E7)', async () => {
    const customerId = await makeCustomer();
    const productId = await makeProduct();
    const start = addDays(today(), 4);
    const overpay = await checkout(cart(customerId, [rental(productId, start, start)], { payments: [{ kind: 'rental', method: 'Cash', amount: RENT + 1 }] }));
    assert.equal(overpay.body.error.code, 'PAYMENT_EXCEEDS_BALANCE');
    const saleOnly = await checkout({ lines: [{ type: 'sale', productId, qty: 1 }], payments: [{ kind: 'sale', method: 'Cash', amount: 100 }], termsAccepted: false });
    assert.equal(saleOnly.body.error.code, 'VALIDATION_FAILED');
    const bad = await checkout(cart(customerId, [rental(productId, start, start)], { payments: [{ kind: 'rental', method: 'Deposit offset', amount: 100 }] }));
    assert.equal(bad.body.error.code, 'PAYMENT_METHOD_INVALID');
    const ok = await checkout(cart(customerId, [rental(productId, start, start)]));
    await Product.updateOne({ _id: productId }, { $set: { rentalPrice: 99_000 } });
    const detail = await call(bookingGet, '/', { user: staff, params: { id: ok.body.rental.booking.id } });
    assert.equal(detail.body.booking.lines[0].unitPrice, RENT);
    assert.equal(detail.body.booking.rentalTotal, RENT);
  });

  test('a mixed cart makes a sale bill (paid in full, stock down) and a rental bill in one transaction', async () => {
    const customerId = await makeCustomer();
    const veil = await makeProduct({ stockQty: 3, rentable: false, rentalPrice: undefined });
    const dress = await makeProduct();
    const start = addDays(today(), 6);
    const r = await checkout(cart(customerId, [{ type: 'sale', productId: veil, qty: 1 }, rental(dress, start, addDays(start, 1))], { payments: [{ kind: 'sale', method: 'UPI', amount: 50_000 }] }));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.sale.invoiceNumber, /^TBV-\d{4}-000001$/);
    assert.equal(r.body.sale.order.status, 'paid');
    assert.match(r.body.rental.bookingNumber, /^BK-\d{4}-000001$/);
    const v = await Product.findById(veil).lean();
    assert.equal(v!.stockQty, 2);
    assert.equal(v!.usableQty, 2);
    // A failure on one bill leaves neither: the rental conflicts, so the sale doesn't happen either.
    const again = await checkout(cart(customerId, [{ type: 'sale', productId: veil, qty: 1 }, rental(dress, start, start)], { payments: [{ kind: 'sale', method: 'UPI', amount: 50_000 }] }));
    assert.equal(again.body.error.code, 'BOOKING_CONFLICT');
    assert.equal((await Product.findById(veil).lean())!.stockQty, 2);
    assert.equal(await Order.countDocuments(), 2);
  });

  test('Staff can’t backdate (403 BACKDATE_NOT_ALLOWED); an Admin can, with a reason, audited', async () => {
    const customerId = await makeCustomer();
    const productId = await makeProduct();
    const yesterday = addDays(today(), -1);
    const s = await checkout(cart(customerId, [rental(productId, yesterday, today())]));
    assert.equal(s.status, 403);
    assert.equal(s.body.error.code, 'BACKDATE_NOT_ALLOWED');
    assert.equal((await checkout(cart(customerId, [rental(productId, yesterday, today())]), admin)).body.error.code, 'VALIDATION_FAILED');
    const a = await checkout(cart(customerId, [rental(productId, yesterday, today())], { backdateReason: 'Entered after the fact' }), admin);
    assert.equal(a.status, 201);
    assert.ok(await AuditLog.exists({ action: 'booking.backdate', entityId: a.body.rental.booking.id }));
  });
});

describe('the state machine: every illegal transition is refused', () => {
  const BODY: Record<Exclude<TransitionAction, 'edit_dates'>, () => unknown> = {
    pickup: () => ({ checklist: { idChecked: true } }),
    return: () => ({ returnDate: today(), lines: [{ lineIndex: 0, condition: 'good' }] }),
    extend: () => ({ newEndDate: addDays(today(), 30) }),
    cancel: () => ({ reason: 'customer_request' }),
    complete: () => ({ note: 'Cleaned early' }),
  };
  const HANDLER: Record<keyof typeof BODY, Handler> = { pickup: pickupPost, return: returnPost, extend: extendPost, cancel: cancelPost, complete: completePost };

  for (const status of ['reserved', 'picked_up', 'returned', 'completed', 'cancelled'] as const) {
    test(`from ${status}`, async () => {
      for (const action of Object.keys(BODY) as (keyof typeof BODY)[]) {
        if (TRANSITIONS[action].from.includes(status)) continue;
        const { id } = await bookingIn(status);
        const before = await Booking.findById(id).lean();
        const r = await call(HANDLER[action], '/', { method: 'POST', user: admin, params: { id }, body: BODY[action]() });
        assert.equal(r.status, 409, `${status} → ${action}: ${JSON.stringify(r.body)}`);
        assert.equal(r.body.error.code, 'INVALID_TRANSITION');
        assert.deepEqual(r.body.error.details, { from: status, action });
        assert.deepEqual((await Booking.findById(id).lean())!.status, before!.status);
      }
    });
  }

  test('the transition table matches the route permissions', async () => {
    const routes: Record<TransitionAction, string> = {
      pickup: 'bookings/[id]/pickup',
      return: 'bookings/[id]/return',
      extend: 'bookings/[id]/extend',
      edit_dates: 'bookings/[id]/dates',
      cancel: 'bookings/[id]/cancel',
      complete: 'bookings/[id]/complete',
    };
    for (const [action, path] of Object.entries(routes) as [TransitionAction, string][]) {
      const mod = (await import(`@/app/api/${path}/route`)) as Record<string, { permission?: string }>;
      const handler = mod.POST ?? mod.PATCH;
      assert.equal(handler?.permission, TRANSITIONS[action].permission, action);
    }
  });

  test('each transition writes its audit row in the same transaction', async () => {
    const { id } = await bookingIn('completed');
    const actions = (await AuditLog.find({ entity: 'booking', entityId: id }).lean()).map((a) => a.action);
    for (const a of ['booking.create', 'booking.pickup', 'booking.return', 'booking.complete']) assert.ok(actions.includes(a), a);
  });
});

/* ---------- transitions in detail ---------- */

describe('return, extend, cancel, dates', () => {
  test('a late, damaged return: late fee from settings, condition recorded, the unit out of service', async () => {
    const productId = await makeProduct();
    const customerId = await makeCustomer();
    const start = addDays(today(), -5);
    const made = await checkout(cart(customerId, [rental(productId, start, addDays(start, 2))], { backdateReason: 'Test: started last week' }), admin);
    const id = made.body.rental.booking.id;
    assert.equal((await call(pickupPost, '/', { user: staff, params: { id }, body: { checklist: { idChecked: true } } })).status, 200);
    // Picked up on the start day (the test ran the pickup today).
    await Booking.updateOne({ _id: id }, { $set: { 'pickup.at': new Date(Date.now() - 5 * 86_400_000) } });

    const body = { returnDate: today(), lines: [{ lineIndex: 0, condition: 'damaged', damageNotes: 'Torn hem', damageCharge: 2_500 }] };
    const quote = await call(returnPost, '/', { user: staff, params: { id }, body: { ...body, dryRun: true }, key: null });
    assert.equal(quote.status, 200, JSON.stringify(quote.body));
    assert.equal(quote.body.quote.lines[0].lateDays, 3);
    assert.equal(quote.body.quote.lateFees, 3 * LATE_FEE);
    assert.equal(quote.body.quote.damageCharges, 2_500);
    assert.equal(await Booking.countDocuments({ status: 'returned' }), 0); // a dry run writes nothing

    // Staff can't backdate a return or change the late fee.
    assert.equal((await call(returnPost, '/', { user: staff, params: { id }, body: { ...body, returnDate: addDays(today(), -1), backdateReason: 'Came back yesterday' } })).body.error.code, 'BACKDATE_NOT_ALLOWED');
    assert.equal((await call(returnPost, '/', { user: staff, params: { id }, body: { ...body, lateFeeOverride: { amount: 0, reason: 'Goodwill' } } })).body.error.code, 'FORBIDDEN');

    const r = await call(returnPost, '/', { user: staff, params: { id }, body: { ...body, payments: [{ kind: 'late_fee', method: 'Cash', amount: 1_000 }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.booking.status, 'returned');
    assert.equal(r.body.booking.lines[0].condition, 'damaged');
    assert.equal(r.body.booking.lateFees, 3 * LATE_FEE);
    assert.ok(r.body.receipt, 'money in on a return issues a receipt');
    const p = await Product.findById(productId).lean();
    assert.equal(p!.usableQty, 0);
    assert.equal(p!.status, 'out_of_service');
    assert.ok(await AuditLog.exists({ action: 'product.out_of_service', entityId: productId }));
    // Returned today: the window is today + the buffer (late return grows it, model-derived).
    assert.equal(r.body.booking.lines[0].blockedUntil, addDays(today(), 2));
  });

  test('extend: free days are taken under the lock; a collision answers BOOKING_CONFLICT with the latest possible end (E2)', async () => {
    const productId = await makeProduct();
    const a = await checkout(cart(await makeCustomer('A'), [rental(productId, addDays(today(), 10), addDays(today(), 12))]));
    await checkout(cart(await makeCustomer('B'), [rental(productId, addDays(today(), 20), addDays(today(), 21))]));
    const id = a.body.rental.booking.id;
    const tooFar = await call(extendPost, '/', { user: staff, params: { id }, body: { newEndDate: addDays(today(), 25) } });
    assert.equal(tooFar.status, 409);
    assert.equal(tooFar.body.error.code, 'BOOKING_CONFLICT');
    assert.equal(tooFar.body.error.details.latestEnd, addDays(today(), 17));
    const dry = await call(extendPost, '/', { user: staff, params: { id }, body: { newEndDate: addDays(today(), 17), dryRun: true }, key: null });
    assert.equal(dry.body.quote.extraDays, 5);
    const ok = await call(extendPost, '/', { user: staff, params: { id }, body: { newEndDate: addDays(today(), 17) } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.booking.lines[0].blockedUntil, addDays(today(), 19));
    assert.ok(ok.body.booking.extensionFees > 0);
  });

  test('cancel is Admin-only (D-302); with money back it needs a step-up; the dates free at once', async () => {
    const { id, productId, customerId } = await bookingIn('reserved');
    assert.equal((await call(cancelPost, '/', { user: staff, params: { id }, body: { reason: 'customer_request' } })).status, 403);
    const pay = await Booking.findById(id).lean();
    await call(paymentsPost, '/', { user: staff, params: { id: String(pay!.orderId) }, body: { kind: 'rental', method: 'Cash', amount: 5_000 } });
    const refunds = { reason: 'customer_request', refunds: [{ kind: 'refund', amount: 5_000, method: 'Cash' }] };
    assert.equal((await call(cancelPost, '/', { user: admin, params: { id }, body: refunds })).body.error.code, 'STEP_UP_REQUIRED');
    const tooMuch = await call(cancelPost, '/', { user: steppedUp(admin), params: { id }, body: { ...refunds, refunds: [{ kind: 'refund', amount: 5_001, method: 'Cash' }] } });
    assert.equal(tooMuch.body.error.code, 'REFUND_EXCEEDS_PAID');
    const ok = await call(cancelPost, '/', { user: steppedUp(admin), params: { id }, body: refunds });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.booking.status, 'cancelled');
    assert.ok(await AuditLog.exists({ action: 'refund' }));
    // Released: the same dates can be booked again.
    assert.equal((await checkout(cart(customerId, [rental(productId, today(), addDays(today(), 2))]))).status, 201);
  });

  test('date edit (T2): Staff forward only; the new window is re-checked', async () => {
    const productId = await makeProduct();
    const a = await checkout(cart(await makeCustomer('A'), [rental(productId, addDays(today(), 10), addDays(today(), 11))]));
    await checkout(cart(await makeCustomer('B'), [rental(productId, addDays(today(), 30), addDays(today(), 31))]));
    const id = a.body.rental.booking.id;
    const back = await call(datesPatch, '/', { method: 'PATCH', user: staff, params: { id }, body: { lines: [{ lineIndex: 0, startDate: addDays(today(), 9), endDate: addDays(today(), 11) }], reason: 'Wedding moved' } });
    assert.equal(back.status, 403);
    const clash = await call(datesPatch, '/', { method: 'PATCH', user: staff, params: { id }, body: { lines: [{ lineIndex: 0, startDate: addDays(today(), 29), endDate: addDays(today(), 30) }], reason: 'Wedding moved' } });
    assert.equal(clash.body.error.code, 'BOOKING_CONFLICT');
    const ok = await call(datesPatch, '/', { method: 'PATCH', user: staff, params: { id }, body: { lines: [{ lineIndex: 0, startDate: addDays(today(), 15), endDate: addDays(today(), 16) }], reason: 'Wedding moved' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.booking.lines[0].blockedUntil, addDays(today(), 18));
    assert.ok(await AuditLog.exists({ action: 'booking.date_edit', entityId: id }));
  });

  test('pickup refuses photo keys it did not issue; notes are audited', async () => {
    const { id } = await bookingIn('reserved');
    const r = await call(pickupPost, '/', { user: staff, params: { id }, body: { checklist: { idChecked: true }, photos: ['https://evil.example/x.jpg'] } });
    assert.equal(r.body.error.code, 'UPLOAD_INVALID');
    const n = await call(bookingPatch, '/', { method: 'PATCH', user: staff, params: { id }, body: { notes: 'Prefers a morning pickup' } });
    assert.equal(n.body.booking.notes, 'Prefers a morning pickup');
    assert.ok(await AuditLog.exists({ action: 'booking.notes', entityId: id }));
  });
});

/* ---------- payments ledger ---------- */

describe('payments ledger', () => {
  test('two parallel payments that each fit but not together: one is refused (order lock)', async () => {
    const { orderId } = await bookingIn('reserved');
    const results = await Promise.all([6_000, 6_000].map((amount) => call(paymentsPost, '/', { user: staff, params: { id: orderId }, body: { kind: 'rental', method: 'Cash', amount } })));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
    assert.equal(results.find((r) => r.status === 400)!.body.error.code, 'PAYMENT_EXCEEDS_BALANCE');
    const order = await call(orderGet, '/', { user: staff, params: { id: orderId } });
    assert.equal(order.body.order.paid, 6_000);
    assert.equal(order.body.order.status, 'partially_paid');
    assert.equal(order.body.payments[0].receiptNumber.startsWith('RCP-'), true);
  });

  test('paid and status are derived from the ledger; Σ in − out = paid', async () => {
    const { orderId } = await bookingIn('reserved');
    await call(paymentsPost, '/', { user: staff, params: { id: orderId }, body: { kind: 'rental', method: 'UPI', amount: RENT } });
    const order = await call(orderGet, '/', { user: staff, params: { id: orderId } });
    assert.equal(order.body.order.status, 'paid');
    assert.equal(order.body.order.balanceDue, 0);
    const rows = await Payment.find({ orderId }).lean();
    assert.equal(
      rows.reduce((n, p) => n + (p.direction === 'in' ? p.amount : -p.amount), 0),
      order.body.order.paid
    );
  });

  test('refunds: Staff 403, Admin needs a step-up, capped at what was paid, audited', async () => {
    const { orderId } = await bookingIn('reserved');
    await call(paymentsPost, '/', { user: staff, params: { id: orderId }, body: { kind: 'rental', method: 'Cash', amount: 4_000 } });
    const body = { amount: 1_000, method: 'Cash', reason: 'Price match' };
    assert.equal((await call(refundsPost, '/', { user: staff, params: { id: orderId }, body })).status, 403);
    assert.equal((await call(refundsPost, '/', { user: admin, params: { id: orderId }, body })).body.error.code, 'STEP_UP_REQUIRED');
    assert.equal((await call(refundsPost, '/', { user: steppedUp(admin), params: { id: orderId }, body: { ...body, amount: 4_001 } })).body.error.code, 'REFUND_EXCEEDS_PAID');
    const ok = await call(refundsPost, '/', { user: steppedUp(admin), params: { id: orderId }, body });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.order.paid, 3_000);
    const row = await AuditLog.findOne({ action: 'refund' }).lean();
    assert.equal(row!.reason, 'Price match');
  });

  test('payments are append-only, and the database refuses fractional money or a window ending before it starts', async () => {
    const { id, orderId } = await bookingIn('reserved');
    await call(paymentsPost, '/', { user: staff, params: { id: orderId }, body: { kind: 'rental', method: 'Cash', amount: 1_000 } });
    await assert.rejects(Payment.updateOne({ orderId }, { $set: { amount: 1 } }), /append-only/);
    await assert.rejects(Payment.deleteMany({ orderId }), /append-only/);
    // Raw driver writes skip Mongoose; the collection validators still hold (code 121).
    const raw = { orderId: new mongoose.Types.ObjectId(orderId), kind: 'rental', direction: 'in', method: 'Cash', takenBy: new mongoose.Types.ObjectId(), at: new Date() };
    await assert.rejects(Payment.collection.insertOne({ ...raw, amount: 10.5 }), (e: { code?: number }) => e.code === 121);
    await assert.rejects(Payment.collection.insertOne({ ...raw, amount: 0 }), (e: { code?: number }) => e.code === 121);
    await assert.rejects(Payment.collection.insertOne({ ...raw, amount: 100, kind: 'gift' }), (e: { code?: number }) => e.code === 121);
    const b = await Booking.collection.findOne({ _id: new mongoose.Types.ObjectId(id) });
    await assert.rejects(Booking.collection.updateOne({ _id: b!._id }, { $set: { 'lines.0.blockedUntil': addDaysDate(b!.lines[0].blockedFrom, -1) } }), (e: { code?: number }) => e.code === 121);
    await assert.rejects(Booking.collection.updateOne({ _id: b!._id }, { $set: { status: 'lost' } }), (e: { code?: number }) => e.code === 121);
  });

  test('void (E26): Admin + step-up; reserved bookings cancelled; the number stays', async () => {
    const { orderId, id } = await bookingIn('reserved');
    assert.equal((await call(voidPost, '/', { user: staff, params: { id: orderId }, body: { reason: 'Entered twice' } })).status, 403);
    assert.equal((await call(voidPost, '/', { user: admin, params: { id: orderId }, body: { reason: 'Entered twice' } })).body.error.code, 'STEP_UP_REQUIRED');
    const v = await call(voidPost, '/', { user: steppedUp(admin), params: { id: orderId }, body: { reason: 'Entered twice' } });
    assert.equal(v.body.order.status, 'void');
    assert.equal((await Booking.findById(id).lean())!.status, 'cancelled');
    const picked = await bookingIn('picked_up');
    assert.equal((await call(voidPost, '/', { user: steppedUp(admin), params: { id: picked.orderId }, body: { reason: 'x void' } })).body.error.code, 'INVALID_TRANSITION');
  });
});

/* ---------- reads, quote, permissions ---------- */

describe('lists, counts, quote', () => {
  test('GET /api/bookings filters (order, due today, period) and counts; GET /api/orders searches by number', async () => {
    const a = await bookingIn('reserved');
    await bookingIn('picked_up');
    const byOrder = await call(bookingsGet, `/api/bookings?orderId=${a.orderId}`, { user: staff });
    assert.equal(byOrder.body.total, 1);
    const pickToday = await call(bookingsGet, '/api/bookings?due=pickup_today', { user: staff });
    assert.equal(pickToday.body.total, 1);
    const counts = await call(countsGet, '/api/bookings/counts', { user: staff });
    assert.deepEqual(counts.body, { all: 2, reserved: 1, picked_up: 1, returned: 0, completed: 0, cancelled: 0 });
    const current = await call(bookingsGet, '/api/bookings?period=current&from=' + today() + '&to=' + addDays(today(), 3), { user: staff });
    assert.equal(current.body.total, 2);
    const number = (await Order.findById(a.orderId).lean())!.number;
    const found = await call(ordersGet, `/api/orders?q=${encodeURIComponent(number)}`, { user: staff });
    assert.equal(found.body.items[0].id, a.orderId);
  });

  test('the quote prices on the server and reports availability with the next free start; nothing is written', async () => {
    const productId = await makeProduct();
    const start = addDays(today(), 5);
    await checkout(cart(await makeCustomer(), [rental(productId, start, addDays(start, 1))]));
    const before = await Promise.all([Booking.countDocuments(), Order.countDocuments(), Payment.countDocuments()]);
    const q = await call(quotePost, '/', { user: staff, body: { lines: [rental(productId, start, start)] }, key: null });
    assert.equal(q.status, 200, JSON.stringify(q.body));
    assert.equal(q.body.rental.total, RENT);
    assert.equal(q.body.availability.ok, false);
    assert.equal(q.body.availability.lines[0].nextAvailableStart, addDays(start, 4));
    assert.deepEqual(await Promise.all([Booking.countDocuments(), Order.countDocuments(), Payment.countDocuments()]), before);
  });

  test('anonymous → 401 on every B5 route; Staff can’t refund, void or cancel', async () => {
    const { id, orderId } = await bookingIn('reserved');
    const routes: [Handler, string, Record<string, string>, unknown][] = [
      [bookingsGet, 'GET', {}, undefined],
      [countsGet, 'GET', {}, undefined],
      [bookingGet, 'GET', { id }, undefined],
      [ordersGet, 'GET', {}, undefined],
      [orderGet, 'GET', { id: orderId }, undefined],
      [ordersPost, 'POST', {}, {}],
      [quotePost, 'POST', {}, {}],
      [paymentsPost, 'POST', { id: orderId }, {}],
      [pickupPost, 'POST', { id }, {}],
      [returnPost, 'POST', { id }, {}],
      [extendPost, 'POST', { id }, {}],
      [completePost, 'POST', { id }, {}],
    ];
    for (const [h, method, params, body] of routes) assert.equal((await call(h, '/', { method, params, body })).status, 401);
    assert.equal(can('staff', 'bookings:cancel'), false);
    assert.equal(can('staff', 'orders:refund'), false);
    assert.equal(can('staff', 'orders:void'), false);
    assert.equal(can('staff', 'orders:create'), true);
  });
});

function addDaysDate(d: Date, n: number) {
  return new Date(d.getTime() + n * 86_400_000);
}
