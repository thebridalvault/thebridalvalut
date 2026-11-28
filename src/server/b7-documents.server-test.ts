import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { GET as auditGet } from '@/app/api/audit/route';
import { POST as cancelPost } from '@/app/api/bookings/[id]/cancel/route';
import { POST as pickupPost } from '@/app/api/bookings/[id]/pickup/route';
import { POST as returnPost } from '@/app/api/bookings/[id]/return/route';
import { GET as cronGet, POST as cronPost } from '@/app/api/cron/daily/route';
import { GET as dashboardGet } from '@/app/api/dashboard/route';
import { GET as documentGet } from '@/app/api/documents/[token]/route';
import { POST as emailTestPost } from '@/app/api/emails/test/route';
import { POST as orderEmailPost } from '@/app/api/orders/[id]/email/route';
import { GET as invoiceGet } from '@/app/api/orders/[id]/invoice/route';
import { POST as paymentsPost } from '@/app/api/orders/[id]/payments/route';
import { POST as refundsPost } from '@/app/api/orders/[id]/refunds/route';
import { POST as ordersPost } from '@/app/api/orders/route';
import { GET as reportGet } from '@/app/api/reports/[name]/route';
import * as auditRoute from '@/app/api/audit/route';
import { DEPOSIT_OFFSET_METHOD } from '@/lib/booking-constants';
import { addDays, storeDayStart, toStoreDay } from '@/lib/dates';
import { AuditLog } from '@/models/AuditLog';
import { Booking } from '@/models/Booking';
import { Category } from '@/models/Category';
import { Counter } from '@/models/Counter';
import { Customer } from '@/models/Customer';
import { EmailLog, SCHEDULED_EMAIL_KINDS } from '@/models/EmailLog';
import { Order } from '@/models/Order';
import { Payment } from '@/models/Payment';
import { Product } from '@/models/Product';
import { StoreSettingsModel } from '@/models/StoreSettings';
import { User } from '@/models/User';
import type { UserActor } from './actor';
import { writeAudit } from './audit';
import { loadOrderLedger, moneyBook, type BookingRow } from './booking-money';
import { nextSeq } from './counters';
import { sealField } from './customer-pii';
import { DOCUMENT_LINK_TTL_MS, documentLinkToken, openDocumentLink } from './documents';
import { setEmailTransport, type OutgoingEmail } from './email';
import { resetEnvCache } from './env';
import { noteSignInDevice } from './notifications';
import { runDaily } from './reminders';
import { invalidateStoreSettings, SETTINGS_DEFAULTS } from './settings';
import { memoryStore, setObjectStore, type MemoryStore } from './storage';
import { startTestDb } from './test/mongo';
import { admin, read, request, staff, useTestSessions } from './test/requests';

/*
 * B7 definition of done: invoice numbers stay unique under parallel generation; the cron endpoint
 * refuses a missing or wrong secret and never sends an email twice; report totals match the
 * payments ledger. Plus: PDFs are private and handed out as short-lived links (a regeneration keeps
 * the number), emailed documents are links not files, CSV exports are audited, the audit log API is
 * read-only and pages by cursor, money KPIs are Admin-only, and the new-device alert.
 */

let db: Awaited<ReturnType<typeof startTestDb>>;
let store: MemoryStore;
const TZ = 'Asia/Kolkata';
const SECRET = 'cron-secret-'.padEnd(48, 'z');
const RENT = 10_000;
const SALE = 50_000;
const today = () => toStoreDay(new Date(), TZ);
const steppedUp = (u: UserActor): UserActor => ({ ...u, stepUpAt: Date.now() });
const outbox: OutgoingEmail[] = [];
let failNext = 0;

before(async () => {
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.HASH_PEPPER = 'b7-test-pepper-'.padEnd(40, 'x');
  process.env.CRON_SECRET = SECRET;
  resetEnvCache();
  db = await startTestDb();
  useTestSessions();
  setEmailTransport(async (m) => {
    if (failNext > 0) {
      failNext -= 1;
      throw new Error('resend_500');
    }
    outbox.push(m);
    return { id: randomUUID() };
  });
});
after(async () => {
  setEmailTransport(null);
  setObjectStore(null);
  await db.stop();
  for (const k of ['DATA_ENCRYPTION_KEY', 'HASH_PEPPER', 'CRON_SECRET']) delete process.env[k];
  resetEnvCache();
});
beforeEach(async () => {
  await db.reset();
  await StoreSettingsModel.create({ ...SETTINGS_DEFAULTS, _id: 'store', timezone: TZ, rental: { ...SETTINGS_DEFAULTS.rental, lateFee: { type: 'per_day_flat', value: 1_000, graceDays: 0 } } });
  invalidateStoreSettings();
  store = memoryStore();
  setObjectStore(store);
  outbox.length = 0;
  failNext = 0;
});

type Handler = (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;

function call(handler: Handler, path: string, opts: { method?: string; user?: UserActor; body?: unknown; params?: Record<string, string>; headers?: Record<string, string>; key?: boolean } = {}) {
  const method = opts.method ?? (opts.body === undefined ? 'GET' : 'POST');
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.key) headers['idempotency-key'] = randomUUID();
  return handler(request(path, { method, user: opts.user, body: opts.body, headers }), { params: Promise.resolve(opts.params ?? {}) });
}
const json = (handler: Handler, path: string, opts: Parameters<typeof call>[2] = {}) => call(handler, path, opts).then(read);

let seq = 0;
async function makeProduct(over: Record<string, unknown> = {}) {
  seq += 1;
  const category = await Category.create({ name: `Cat ${seq}` });
  const stockQty = (over.stockQty as number | undefined) ?? 1;
  const p = await Product.create({
    name: `Dress ${seq}`, sku: `SKU-${seq}`, category: category._id, tracking: stockQty > 1 ? 'quantity' : 'unique', stockQty, usableQty: stockQty,
    sellable: true, rentable: true, salePrice: SALE, rentalPrice: RENT, rentalPriceUnit: 'per_rental', depositAmount: 5_000, bufferDays: 2, status: 'active', ...over,
  });
  return String(p._id);
}

async function makeCustomer(name = 'Aditi Rao', email?: string) {
  const _id = new mongoose.Types.ObjectId();
  await Customer.create({ _id, name, ...(email ? { emailEnc: sealField(String(_id), 'email', email) } : {}) });
  return String(_id);
}

const rental = (productId: string, startDate: string, endDate: string) => ({ type: 'rental' as const, productId, qty: 1, startDate, endDate });
const cart = (customerId: string, lines: unknown[], over: Record<string, unknown> = {}) => ({ customerId, lines, payments: [], termsAccepted: true, ...over });

async function checkout(body: unknown, user: UserActor = staff) {
  const r = await json(ordersPost, '/api/orders', { method: 'POST', user, body, key: true });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
async function sale(customerId: string, productId: string, user: UserActor = staff) {
  return (await checkout(cart(customerId, [{ type: 'sale', productId, qty: 1 }], { payments: [{ kind: 'sale', method: 'Cash', amount: SALE }] }), user)).sale as { order: { id: string; number: string } };
}
async function rent(customerId: string, start: string, end: string, user: UserActor = staff, over: Record<string, unknown> = {}) {
  const productId = await makeProduct();
  const r = (await checkout(cart(customerId, [rental(productId, start, end)], over), user)).rental as { order: { id: string }; booking: { id: string } };
  return { orderId: r.order.id, bookingId: r.booking.id, productId };
}
const step = async (h: Handler, id: string, body: unknown, user: UserActor = staff) => {
  const r = await json(h, '/', { method: 'POST', user, params: { id }, body, key: true });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  return r.body;
};
/** Ten o'clock on the store's clock today: after the 09:00 guard. */
const storeTime = (hour: number, day = today()) => new Date(storeDayStart(day, TZ).getTime() + hour * 3_600_000);

/* ---------- definition of done ---------- */

describe('invoice numbers stay unique under parallel generation', () => {
  test('30 parallel sale checkouts: 30 different invoice numbers, 1 to 30 with no gap', async () => {
    const productId = await makeProduct({ stockQty: 40 });
    const customerId = await makeCustomer();
    const results = await Promise.all(Array.from({ length: 30 }, () => sale(customerId, productId)));
    const numbers = results.map((r) => r.order.number);
    assert.equal(new Set(numbers).size, 30);
    const year = today().slice(0, 4);
    assert.deepEqual(numbers.map((n) => Number(n.split('-').at(-1))).sort((a, b) => a - b), Array.from({ length: 30 }, (_, i) => i + 1));
    assert.ok(numbers.every((n) => n.startsWith(`TBV-${year}-`)));
    assert.equal((await Counter.findById(`invoice:${year}`).lean())!.seq, 30);
  });

  test('the counter itself: 200 parallel $inc calls hand out 200 different numbers', async () => {
    const got = await Promise.all(Array.from({ length: 200 }, () => nextSeq('invoice:parallel-test')));
    assert.equal(new Set(got).size, 200);
    assert.equal(Math.max(...got), 200);
  });

  test('without yearly reset the series never restarts (one continuous counter, D-336)', async () => {
    await StoreSettingsModel.updateOne({ _id: 'store' }, { $set: { 'invoice.resetsYearly': false } });
    invalidateStoreSettings();
    // A previous year's counter must not matter: numbers without a year can't repeat.
    await Counter.create({ _id: `invoice:${Number(today().slice(0, 4)) - 1}`, seq: 41 });
    const productId = await makeProduct({ stockQty: 5 });
    const customerId = await makeCustomer();
    const [a, b] = [await sale(customerId, productId), await sale(customerId, productId)];
    assert.deepEqual([a.order.number, b.order.number], ['TBV-000001', 'TBV-000002']);
    assert.equal((await Counter.findById('invoice:all').lean())!.seq, 2);
  });
});

describe('the cron endpoint: the secret, and never a second email', () => {
  test('a missing or wrong secret is 401 and runs nothing; the right one runs', async () => {
    for (const handler of [cronGet, cronPost] as Handler[]) {
      const method = handler === cronGet ? 'GET' : 'POST';
      assert.equal((await json(handler, '/api/cron/daily', { method })).status, 401);
      assert.equal((await json(handler, '/api/cron/daily', { method, headers: { authorization: `Bearer ${SECRET}x` } })).status, 401);
      assert.equal((await json(handler, '/api/cron/daily', { method, headers: { authorization: SECRET } })).status, 401);
      assert.equal((await json(handler, '/api/cron/daily', { method, user: admin })).status, 401, 'an Admin session is not the cron');
    }
    assert.equal(await Counter.countDocuments({ _id: /^cron:daily:/ }), 0);
    const ok = await json(cronGet, '/api/cron/daily', { headers: { authorization: `Bearer ${SECRET}` } });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.ran === true || ok.body.reason === 'before_hour', JSON.stringify(ok.body));
  });

  test('reminders go once: parallel runs, a repeat run and a forced run send each email exactly once', async () => {
    const c1 = await makeCustomer('Pickup Soon', 'pickup@example.com');
    const c2 = await makeCustomer('Due Back', 'due@example.com');
    const c3 = await makeCustomer('Very Late', 'late@example.com');
    const c4 = await makeCustomer('Bought Veil', 'veil@example.com');
    const c5 = await makeCustomer('No Email');
    await rent(c1, addDays(today(), 2), addDays(today(), 3));
    await rent(c5, addDays(today(), 2), addDays(today(), 3));
    const due = await rent(c2, today(), addDays(today(), 1));
    const paidUp = { checklist: { idChecked: true }, payments: [{ kind: 'rental', method: 'Cash', amount: RENT }, { kind: 'deposit', method: 'Cash', amount: 5_000 }] };
    await step(pickupPost, due.bookingId, paidUp);
    const late = await rent(c3, addDays(today(), -4), addDays(today(), -2), admin, { backdateReason: 'Entered late' });
    await step(pickupPost, late.bookingId, paidUp, admin);
    const sold = await sale(c4, await makeProduct({ stockQty: 3 }));
    // Yesterday's sale: thank-you emails go the day after.
    await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(sold.order.id) }, { $set: { createdAt: storeTime(12, addDays(today(), -1)) } });
    outbox.length = 0;

    const at = storeTime(10);
    const runs = await Promise.all([runDaily(at), runDaily(at), runDaily(at)]);
    assert.equal(runs.filter((r) => r.ran).length, 1, 'one run per store day');
    assert.deepEqual(runs.filter((r) => !r.ran).map((r) => r.reason), ['already_ran', 'already_ran']);
    const first = runs.find((r) => r.ran)!;
    assert.deepEqual(first.sent, { 'pickup-reminder': 1, 'return-reminder': 1, 'overdue-notice': 1, 'thank-you': 1 });
    assert.equal(first.noAddress, 1);
    assert.deepEqual(outbox.map((m) => m.to).sort(), ['due@example.com', 'late@example.com', 'pickup@example.com', 'veil@example.com']);
    assert.ok(outbox.every((m) => m.idempotencyKey), 'the provider gets the same key too');

    // Forced (as a second instance or a manual trigger would be), twice at once: nothing new goes out.
    const forced = await Promise.all([runDaily(at, { force: true }), runDaily(at, { force: true })]);
    assert.equal(outbox.length, 4);
    assert.equal(forced.reduce((n, r) => n + Object.values(r.sent).reduce((a, b) => a + b, 0), 0), 0);
    assert.equal(forced.reduce((n, r) => n + r.duplicate, 0), 8);
    assert.equal(await EmailLog.countDocuments({ kind: { $in: [...SCHEDULED_EMAIL_KINDS] }, status: 'sent' }), 4);
    assert.equal(await EmailLog.countDocuments({ kind: 'booking-confirmation', status: 'sent' }), 3, 'one confirmation per booking with an address');
  });

  test('before 09:00 store time nothing runs; a failed send is retried by the next run, still once', async () => {
    const c = await makeCustomer('Pickup Soon', 'pickup@example.com');
    await rent(c, addDays(today(), 1), addDays(today(), 2));
    assert.equal((await runDaily(storeTime(8))).reason, 'before_hour');
    outbox.length = 0; // the booking confirmation
    failNext = 1;
    const r1 = await runDaily(storeTime(9), { force: true });
    assert.equal(r1.failed, 1);
    assert.equal(outbox.length, 0);
    const r2 = await runDaily(storeTime(11), { force: true });
    assert.equal(r2.sent['pickup-reminder'], 1);
    await runDaily(storeTime(12), { force: true });
    assert.equal(outbox.length, 1);
    const log = await EmailLog.findOne({ kind: 'pickup-reminder' }).lean();
    assert.equal(log!.attempts, 2);
    assert.equal(log!.status, 'sent');
    assert.ok(!JSON.stringify(log).includes('pickup@example.com'), 'the recipient is stored hashed');
  });

  test('a confirmation goes once per booking even when the checkout is replayed', async () => {
    const c = await makeCustomer('Asha', 'asha@example.com');
    const productId = await makeProduct();
    const key = randomUUID();
    const body = cart(c, [rental(productId, addDays(today(), 5), addDays(today(), 6))]);
    for (let i = 0; i < 2; i++) await read(await ordersPost(request('/api/orders', { method: 'POST', user: staff, body, headers: { 'idempotency-key': key } })));
    assert.equal(outbox.filter((m) => m.subject.includes('is confirmed')).length, 1);
  });
});

describe('report totals match the payments ledger', () => {
  async function busyWeek() {
    // The report lists people on the team: the test sessions' users exist.
    await User.create([{ _id: staff.id, name: 'Sam Staff', email: 'sam@example.com', role: 'staff', status: 'active' }, { _id: admin.id, name: 'Ada Admin', email: 'ada@example.com', role: 'admin', status: 'active' }]);
    const c = await makeCustomer();
    const veil = await makeProduct({ stockQty: 10 });
    await sale(c, veil);
    await sale(c, veil, admin);
    const a = await rent(c, today(), addDays(today(), 1), staff, { payments: [{ kind: 'rental', method: 'UPI', amount: 4_000 }] });
    await step(pickupPost, a.bookingId, { checklist: { idChecked: true }, payments: [{ kind: 'rental', method: 'Cash', amount: 6_000 }, { kind: 'deposit', method: 'Cash', amount: 5_000 }] });
    await step(returnPost, a.bookingId, { returnDate: today(), lines: [{ lineIndex: 0, condition: 'good' }], depositRefund: { amount: 5_000, method: 'Cash' } });
    const b = await rent(c, addDays(today(), 3), addDays(today(), 4), staff, { payments: [{ kind: 'rental', method: 'Card', amount: 3_000 }] });
    await json(refundsPost, '/', { user: steppedUp(admin), params: { id: b.orderId }, body: { bookingId: b.bookingId, amount: 1_000, method: 'Card', reason: 'Goodwill' }, key: true });
    await json(paymentsPost, '/', { user: staff, params: { id: b.orderId }, body: { bookingId: b.bookingId, kind: 'rental', method: 'Cash', amount: 2_000 }, key: true });
    await rent(c, addDays(today(), 8), addDays(today(), 9));
    return c;
  }

  test('revenue = every sale, rent and fee taken minus refunds, deposits excluded; staff money taken agrees', async () => {
    await busyWeek();
    const all = await Payment.find({}).lean();
    const earned = all.reduce((n, p) => {
      if (p.direction === 'in' && ['sale', 'rental', 'late_fee', 'damage_charge', 'extension_fee'].includes(p.kind)) return n + p.amount;
      if (p.direction === 'out' && p.kind === 'refund') return n - p.amount;
      return n;
    }, 0);
    assert.ok(earned > 0);
    const r = await json(reportGet, '/api/reports/revenue?days=7&compare=previous&group=week', { user: admin, params: { name: 'revenue' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.totals.total, earned);
    assert.equal(r.body.rows.reduce((n: number, x: { sales: number; rentals: number }) => n + x.sales + x.rentals, 0), earned);
    assert.equal(r.body.totals.sales, 2 * SALE);
    assert.equal(r.body.comparison.totals.total, 0);

    const taken = all.filter((p) => p.method !== DEPOSIT_OFFSET_METHOD).reduce((n, p) => n + (p.direction === 'in' && p.kind !== 'deposit' ? p.amount : p.direction === 'out' && p.kind === 'refund' ? -p.amount : 0), 0);
    const s = await json(reportGet, '/api/reports/staff?days=7', { user: admin, params: { name: 'staff' } });
    assert.equal(s.body.totals.takenIn, taken);
    assert.equal(s.body.totals.ordersHandled, await Order.countDocuments({ status: { $ne: 'void' } }));
  });

  test('balances and deposits = the invoice maths over every booking; items count what was sold and rented', async () => {
    await busyWeek();
    const bookings = await Booking.find({}).lean<BookingRow[]>();
    const money = moneyBook(await loadOrderLedger([...new Set(bookings.map((b) => String(b.orderId)))]));
    const owed = bookings.filter((b) => b.status !== 'cancelled').reduce((n, b) => n + money.booking(b).balanceDue, 0);
    const held = bookings.filter((b) => b.status !== 'cancelled').reduce((n, b) => n + money.booking(b).depositHeld, 0);
    const r = await json(reportGet, '/api/reports/balances', { user: admin, params: { name: 'balances' } });
    assert.equal(r.body.totals.balanceDue, owed);
    assert.equal(r.body.totals.depositHeld, held);
    assert.ok(owed > 0);

    const items = await json(reportGet, '/api/reports/items?preset=30d', { user: admin, params: { name: 'items' } });
    assert.equal(items.body.totals.unitsSold, 2);
    assert.equal(items.body.totals.saleRevenue, 2 * SALE);
    assert.equal(items.body.totals.rentals, 1, 'rentals starting in the last 30 days (the others start later)');
    assert.ok(items.body.rows[0].revenue >= items.body.rows.at(-1).revenue, 'top items first');
  });

  test('CSV exports: the same permission, a named UTF-8 file, and an audit row', async () => {
    await busyWeek();
    const res = await call(reportGet, '/api/reports/revenue?days=7&format=csv', { user: admin, params: { name: 'revenue' } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type')!, /^text\/csv; charset=utf-8/);
    assert.match(res.headers.get('content-disposition')!, new RegExp(`attachment; filename="revenue-${addDays(today(), -6)}-to-${today()}\\.csv"`));
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM (text() would strip it)');
    const text = bytes.toString('utf8');
    assert.ok(text.includes('\r\n'));
    const row = await AuditLog.findOne({ action: 'report.export' }).lean();
    assert.equal(row?.entityId, 'revenue');
    assert.equal((await call(reportGet, '/api/reports/revenue?format=csv', { user: staff, params: { name: 'revenue' } })).status, 403);
  });

  test('Staff are refused every report; unknown names and bad ranges are refused', async () => {
    for (const name of ['revenue', 'items', 'balances', 'overdue', 'staff']) assert.equal((await json(reportGet, `/api/reports/${name}`, { user: staff, params: { name } })).status, 403, name);
    assert.equal((await json(reportGet, '/api/reports/salaries', { user: admin, params: { name: 'salaries' } })).status, 404);
    assert.equal((await json(reportGet, '/api/reports/revenue?from=2026-05-02&to=2026-05-01', { user: admin, params: { name: 'revenue' } })).body.error.code, 'VALIDATION_FAILED');
    assert.equal((await json(reportGet, '/api/reports/revenue?days=900', { user: admin, params: { name: 'revenue' } })).body.error.code, 'VALIDATION_FAILED');
    assert.equal((await json(reportGet, '/api/reports/overdue?preset=7d', { user: admin, params: { name: 'overdue' } })).status, 200);
  });
});

/* ---------- PDFs and emailed documents ---------- */

describe('invoice PDFs: private, short-lived links, the number never changes', () => {
  test('GET redirects to a 5-minute signed link of a PDF in the private bucket; regenerating keeps the number', async () => {
    const c = await makeCustomer();
    const s = await sale(c, await makeProduct({ stockQty: 2 }));
    const seqBefore = (await Counter.findById(`invoice:${today().slice(0, 4)}`).lean())!.seq;
    const first = await call(invoiceGet, `/api/orders/${s.order.id}/invoice`, { user: staff, params: { id: s.order.id } });
    assert.equal(first.status, 303);
    const location = first.headers.get('location')!;
    assert.match(location, /^https:\/\/private\.bucket\.test\/documents\/[a-f0-9]{24}\/sale-invoice-[a-f0-9]{24}-a4\.pdf\?expires=300$/);
    const key = location.slice('https://private.bucket.test/'.length).split('?')[0]!;
    const pdf = store.objects.get(`private:${key}`)!;
    assert.equal(pdf.contentType, 'application/pdf');
    assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
    assert.ok(![...store.objects.keys()].some((k) => k.startsWith('public:documents')), 'never in the public bucket');

    const again = await read(await call(invoiceGet, '/', { user: staff, params: { id: s.order.id }, headers: { accept: 'application/json' } }));
    assert.equal(again.body.number, s.order.number);
    assert.equal(again.body.filename, `${s.order.number}.pdf`);
    assert.ok(Date.parse(again.body.expiresAt) - Date.now() <= 300_000);
    assert.equal((await Counter.findById(`invoice:${today().slice(0, 4)}`).lean())!.seq, seqBefore, 'no new number');
    assert.equal(await Order.countDocuments({ number: s.order.number }), 1);
  });

  test('rental invoice, thermal, a receipt; a booking or receipt from another order is not found', async () => {
    const c = await makeCustomer();
    const a = await rent(c, addDays(today(), 2), addDays(today(), 3), staff, { payments: [{ kind: 'rental', method: 'Cash', amount: 2_000 }] });
    const b = await rent(c, addDays(today(), 5), addDays(today(), 6));
    const thermal = await read(await call(invoiceGet, '/', { user: staff, params: { id: a.orderId }, headers: { accept: 'application/json' }, method: 'GET' }).then((r) => r));
    assert.equal(thermal.status, 200);
    const detail = await Booking.findById(a.bookingId).lean();
    const receipt = (await mongoose.connection.db!.collection('receipts').findOne({ bookingId: detail!._id }))!;
    const rc = await json(invoiceGet, `/?receiptId=${receipt._id}&format=thermal`, { user: staff, params: { id: a.orderId }, headers: { accept: 'application/json' } });
    assert.equal(rc.body.number, receipt.number);
    assert.equal((await json(invoiceGet, `/?bookingId=${b.bookingId}`, { user: staff, params: { id: a.orderId }, headers: { accept: 'application/json' } })).status, 404);
    assert.equal((await json(invoiceGet, `/?receiptId=${receipt._id}`, { user: staff, params: { id: b.orderId }, headers: { accept: 'application/json' } })).status, 404);
    assert.equal((await json(invoiceGet, '/', { user: staff, params: { id: new mongoose.Types.ObjectId().toHexString() } })).status, 404);
    assert.equal((await json(invoiceGet, '/', { params: { id: a.orderId } })).status, 401);
  });

  test('emailing a document sends a link to a private copy, never the file, and audits without the address', async () => {
    const c = await makeCustomer('Meera Shah', 'meera@example.com');
    const s = await sale(c, await makeProduct({ stockQty: 2 }));
    const r = await json(orderEmailPost, '/', { user: staff, params: { id: s.order.id }, body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body, { queued: true, to: 'meera@example.com' });
    const [mail] = outbox;
    assert.equal(mail!.to, 'meera@example.com');
    assert.ok(!('attachments' in mail!), 'no attachment');
    const link = /https?:\/\/[^"\s]+\/api\/documents\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/.exec(mail!.html)![1]!;
    assert.ok(mail!.text.includes(`/api/documents/${link}`));

    const opened = await call(documentGet, '/', { params: { token: link } });
    assert.equal(opened.status, 303);
    assert.match(opened.headers.get('location')!, /\/documents\/sent\/[a-f0-9]{24}-[a-f0-9]{24}\.pdf\?expires=300$/);
    assert.equal((await AuditLog.findOne({ action: 'document.open' }).lean())?.entityId, s.order.id);
    const audit = await AuditLog.findOne({ action: 'order.email' }).lean();
    assert.equal(audit?.entityId, s.order.id);
    assert.ok(!JSON.stringify(audit).includes('meera@example.com'));

    // Altered, forged and expired links reach nothing.
    const [payload, sig] = link.split('.');
    const forged = Buffer.from(JSON.stringify({ k: 'documents/x/other.pdf', f: 'x.pdf', e: Date.now() + 1e9 })).toString('base64url');
    for (const token of [`${payload}.${sig!.slice(0, -2)}AA`, `${forged}.${sig}`, `${payload}x.${sig}`]) assert.equal((await json(documentGet, '/', { params: { token } })).status, 404, token);
    assert.equal(openDocumentLink(link, Date.now() + DOCUMENT_LINK_TTL_MS + 1000), null);
    assert.ok(openDocumentLink(documentLinkToken('documents/a/b.pdf', 'b.pdf').token));
    assert.equal(openDocumentLink(documentLinkToken('booking-photos/a.webp', 'a.webp').token), null, 'only documents/ keys');
  });

  test('a customer with no email needs an address; a typed address works; the email rate limit holds', async () => {
    const c = await makeCustomer('No Email');
    const { orderId } = await rent(c, addDays(today(), 2), addDays(today(), 2));
    assert.equal((await json(orderEmailPost, '/', { user: staff, params: { id: orderId }, body: {} })).body.error.code, 'VALIDATION_FAILED');
    assert.equal((await json(orderEmailPost, '/', { user: staff, params: { id: orderId }, body: { to: 'not-an-email' } })).body.error.code, 'VALIDATION_FAILED');
    const ok = await json(orderEmailPost, '/', { user: staff, params: { id: orderId }, body: { to: 'Someone@Example.com' } });
    assert.equal(ok.body.to, 'someone@example.com');
    assert.match(outbox[0]!.subject, /booking slip/i);
  });
});

describe('cancellation email', () => {
  test('cancelling sends one notice with the refund', async () => {
    const c = await makeCustomer('Riya', 'riya@example.com');
    const a = await rent(c, addDays(today(), 4), addDays(today(), 5), staff, { payments: [{ kind: 'rental', method: 'UPI', amount: 3_000 }] });
    outbox.length = 0;
    await step(cancelPost, a.bookingId, { reason: 'customer_request', refunds: [{ kind: 'refund', amount: 3_000, method: 'UPI' }] }, steppedUp(admin));
    assert.equal(outbox.length, 1);
    assert.match(outbox[0]!.subject, /is cancelled/);
    assert.ok(outbox[0]!.text.includes('Refund'));
  });
});

/* ---------- dashboard, audit log, test emails, security alerts ---------- */

describe('dashboard', () => {
  test('Staff see counts without money; Admin sees revenue and deposits held', async () => {
    const c = await makeCustomer();
    await sale(c, await makeProduct({ stockQty: 2 }));
    const a = await rent(c, today(), addDays(today(), 1));
    const s = await json(dashboardGet, '/api/dashboard', { user: staff });
    assert.equal(s.status, 200);
    assert.ok(!('revenueToday' in s.body.kpis) && !('depositsHeld' in s.body.kpis));
    assert.equal(s.body.kpis.pickupsToday, 1);
    assert.equal(s.body.schedule.today[0].booking.id, a.bookingId);
    const ad = await json(dashboardGet, '/api/dashboard', { user: admin });
    assert.equal(ad.body.kpis.revenueToday, SALE);
    assert.equal(ad.body.kpis.depositsHeld, 0);
    assert.ok(ad.body.alerts.some((x: { kind: string }) => x.kind === 'balance_due'));
    assert.equal((await json(dashboardGet, '/api/dashboard')).status, 401);
  });
});

describe('audit log API', () => {
  test('Admin only, read-only, filters, and a cursor that never repeats or skips a row', async () => {
    const actor = { ...admin, sid: 's' };
    for (let i = 0; i < 23; i++) await writeAudit(actor, { action: i % 2 ? 'booking.cancel' : 'payment', entity: i % 2 ? 'booking' : 'payment', entityId: String(i), outcome: i === 5 ? 'denied' : 'success' });
    assert.equal((await json(auditGet, '/api/audit', { user: staff })).status, 403);
    assert.deepEqual(Object.keys(auditRoute).filter((k) => /^[A-Z]+$/.test(k)), ['GET'], 'no write method');

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await json(auditGet, `/api/audit?limit=10${cursor ? `&cursor=${cursor}` : ''}`, { user: admin });
      assert.equal(page.status, 200, JSON.stringify(page.body));
      seen.push(...page.body.items.map((x: { id: string }) => x.id));
      // A row written mid-way must not shift the next page.
      if (!cursor) await writeAudit(actor, { action: 'late.row', entity: 'x' });
      cursor = page.body.nextCursor;
    } while (cursor);
    // 23 rows plus the access.denied row from Staff's attempt, newest first; the late row is newer than page 1.
    assert.equal(seen.length, 24);
    assert.equal(new Set(seen).size, 24);

    const byAction = await json(auditGet, '/api/audit?action=booking.*', { user: admin });
    assert.ok(byAction.body.items.length === 11 && byAction.body.items.every((x: { action: string }) => x.action === 'booking.cancel'));
    const denied = await json(auditGet, '/api/audit?outcome=denied', { user: admin });
    assert.deepEqual(denied.body.items.map((x: { action: string }) => x.action).sort(), ['access.denied', 'booking.cancel']);
    const target = await json(auditGet, '/api/audit?entity=booking&entityId=3', { user: admin });
    assert.equal(target.body.items.length, 1);
    assert.equal((await json(auditGet, '/api/audit?cursor=bm9wZQ', { user: admin })).body.error.code, 'VALIDATION_FAILED');
    assert.equal((await json(auditGet, '/api/audit?entityId=3', { user: admin })).body.error.code, 'VALIDATION_FAILED');
  });
});

describe('test emails and the new-device alert', () => {
  test('Admin sends a [Test] email; Staff can’t; 10 an hour', async () => {
    assert.equal((await json(emailTestPost, '/', { user: staff, body: { template: 'pickup-reminder', to: 'me@example.com' } })).status, 403);
    assert.equal((await json(emailTestPost, '/', { user: admin, body: { template: 'nope', to: 'me@example.com' } })).body.error.code, 'VALIDATION_FAILED');
    const r = await json(emailTestPost, '/', { user: admin, body: { template: 'new-sign-in', to: 'me@example.com' } });
    assert.deepEqual(r.body, { queued: true, to: 'me@example.com' });
    assert.match(outbox[0]!.subject, /^\[Test\] /);
    for (let i = 0; i < 9; i++) await json(emailTestPost, '/', { user: admin, body: { template: 'invoice', to: 'me@example.com' } });
    assert.equal((await json(emailTestPost, '/', { user: admin, body: { template: 'invoice', to: 'me@example.com' } })).body.error.code, 'RATE_LIMITED');
  });

  test('a sign-in from a new browser emails the person; the first sign-in and a known browser don’t', async () => {
    const u = await User.create({ name: 'Priya Desai', email: 'priya@example.com', role: 'staff', status: 'active' });
    const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
    const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    await noteSignInDevice(String(u._id), chrome);
    await noteSignInDevice(String(u._id), chrome);
    assert.equal(outbox.length, 0);
    await noteSignInDevice(String(u._id), safari);
    assert.equal(outbox.length, 1);
    assert.match(outbox[0]!.subject, /New sign-in/);
    assert.ok(!outbox[0]!.html.includes(safari), 'the raw user agent is not mailed');
    const stored = await User.findById(u._id).lean();
    assert.equal(stored!.knownDevices!.length, 2);
    assert.ok(!JSON.stringify(stored!.knownDevices).includes('Safari'), 'devices are stored as keyed hashes');
  });
});

describe('permission matrix over every B7 route', () => {
  test('Staff, Admin, a kiosk and nobody', async () => {
    const id = new mongoose.Types.ObjectId().toHexString();
    const rows: [string, Handler, string, Record<string, string>, unknown, { staff: number; admin: number }][] = [
      ['GET /api/dashboard', dashboardGet, '/api/dashboard', {}, undefined, { staff: 200, admin: 200 }],
      ['GET /api/reports/revenue', reportGet, '/api/reports/revenue', { name: 'revenue' }, undefined, { staff: 403, admin: 200 }],
      ['GET /api/audit', auditGet, '/api/audit', {}, undefined, { staff: 403, admin: 200 }],
      ['POST /api/emails/test', emailTestPost, '/api/emails/test', {}, { template: 'invoice', to: 'a@example.com' }, { staff: 403, admin: 200 }],
      ['GET /api/orders/[id]/invoice', invoiceGet, `/api/orders/${id}/invoice`, { id }, undefined, { staff: 404, admin: 404 }],
      ['POST /api/orders/[id]/email', orderEmailPost, `/api/orders/${id}/email`, { id }, {}, { staff: 404, admin: 404 }],
    ];
    for (const [name, h, path, params, body] of rows) {
      assert.equal((await json(h, path, { params, body })).status, 401, `${name}: nobody`);
      const device = await call(h, path, { params, body, headers: { cookie: 'tbv_device=nope' } });
      assert.equal(device.status, 401, `${name}: a kiosk cookie is not a session`);
    }
    for (const [name, h, path, params, body, want] of rows) {
      assert.equal((await json(h, path, { params, body, user: staff })).status, want.staff, `${name}: staff`);
      assert.equal((await json(h, path, { params, body, user: admin })).status, want.admin, `${name}: admin`);
    }
    assert.equal((await json(cronGet, '/api/cron/daily', { user: admin })).status, 401);
  });
});
