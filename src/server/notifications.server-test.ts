import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { GET as messagesGet } from '@/app/api/bookings/[id]/messages/route';
import { POST as pickupPost } from '@/app/api/bookings/[id]/pickup/route';
import { POST as returnPost } from '@/app/api/bookings/[id]/return/route';
import { GET as cronNotificationsGet, POST as cronNotificationsPost } from '@/app/api/cron/notifications/route';
import { POST as cronRemindersPost } from '@/app/api/cron/reminders/route';
import { POST as consentPost } from '@/app/api/customers/[id]/whatsapp/route';
import { POST as resendPost } from '@/app/api/notifications/[id]/resend/route';
import { GET as notificationsGet } from '@/app/api/notifications/route';
import { GET as statsGet } from '@/app/api/notifications/stats/route';
import { POST as testPost } from '@/app/api/notifications/test/route';
import { POST as paymentsPost } from '@/app/api/orders/[id]/payments/route';
import { POST as ordersPost } from '@/app/api/orders/route';
import { GET as webhookGet, POST as webhookPost } from '@/app/api/webhooks/whatsapp/route';
import { formatMoney } from '@/lib/billing';
import { addDays, storeDayStart, toStoreDay } from '@/lib/dates';
import { rentalInvoice } from '@/lib/invoice';
import { AuditLog } from '@/models/AuditLog';
import { Category } from '@/models/Category';
import { Customer } from '@/models/Customer';
import { EmailLog } from '@/models/EmailLog';
import { Notification } from '@/models/Notification';
import { Product } from '@/models/Product';
import { StoreSettingsModel } from '@/models/StoreSettings';
import { User } from '@/models/User';
import { WhatsAppInbound } from '@/models/WhatsAppInbound';
import type { UserActor } from './actor';
import { bookingDetail, orderDto } from './booking-views';
import { phoneIndexOf, sealField } from './customer-pii';
import { setEmailTransport } from './email';
import { resetEnvCache } from './env';
import { setProvider } from './notifications/index';
import type { MessagingProvider, SendResult, TemplateMessage } from './notifications/provider';
import { drainQueue, sendNow, UNKNOWN_HOLD_MS } from './notifications/worker';
import { createDueReminders } from './reminders';
import { invalidateStoreSettings, SETTINGS_DEFAULTS } from './settings';
import { memoryStore, setObjectStore } from './storage';
import { startTestDb } from './test/mongo';
import { admin, read, request, staff, useTestSessions } from './test/requests';

/*
 * Customer WhatsApp messages (docs/whatsapp/plan.md §12): the bill carries the invoice's own amounts;
 * nothing is sent twice (parallel cron runs, retries, a timeout, a double-clicked resend); no
 * consent means no message and STOP opts out at once; reminders follow the store's clock, quiet
 * hours and the overdue cadence, and stop on return; the webhook needs Meta's signature and never
 * moves a status backwards; checkout never waits on WhatsApp; every new route checks permissions.
 */

let db: Awaited<ReturnType<typeof startTestDb>>;
const TZ = 'Asia/Kolkata';
const SECRET = 'cron-secret-'.padEnd(48, 'z');
const APP_SECRET = 'meta-app-secret-for-tests';
const VERIFY = 'verify-token-'.padEnd(40, 'v');
const RENT = 300_000;
const today = () => toStoreDay(new Date(), TZ);
const storeTime = (hour: number, day = today()) => new Date(storeDayStart(day, TZ).getTime() + hour * 3_600_000);
const steppedUp = (u: UserActor): UserActor => ({ ...u, stepUpAt: Date.now() });

/* ---------- a fake WhatsApp ---------- */

type Mode = 'ok' | 'retry' | 'unknown' | 'permanent' | 'unreachable';
const sent: TemplateMessage[] = [];
let calls = 0;
let uploads = 0;
let mode: Mode = 'ok';
let delayMs = 0;
let providerName: MessagingProvider['name'] = 'test';
const fake: MessagingProvider = {
  get name() {
    return providerName;
  },
  async sendTemplate(m): Promise<SendResult> {
    calls += 1;
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (mode === 'retry') return { ok: false, class: 'retry', code: '131016', title: 'Service unavailable' };
    if (mode === 'unknown') return { ok: false, class: 'retry', unknownOutcome: true, code: 'network', title: 'Timed out' };
    if (mode === 'permanent') return { ok: false, class: 'permanent', code: '132000', title: 'Parameter mismatch' };
    if (mode === 'unreachable') return { ok: false, class: 'recipient', code: '131026', title: 'Undeliverable' };
    sent.push(m);
    return { ok: true, id: `wamid.${randomUUID()}` };
  },
  async uploadMedia() {
    uploads += 1;
    return { ok: true, id: `media-${uploads}` };
  },
};

before(async () => {
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.HASH_PEPPER = 'wa-test-pepper-'.padEnd(40, 'x');
  process.env.CRON_SECRET = SECRET;
  process.env.WHATSAPP_APP_SECRET = APP_SECRET;
  process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = VERIFY;
  process.env.WHATSAPP_PHONE_NUMBER_ID = '1234567890';
  resetEnvCache();
  db = await startTestDb();
  useTestSessions();
  setProvider(fake);
  setEmailTransport(async () => ({ id: randomUUID() }));
});
after(async () => {
  setProvider(null);
  setEmailTransport(null);
  setObjectStore(null);
  await db.stop();
  for (const k of ['DATA_ENCRYPTION_KEY', 'HASH_PEPPER', 'CRON_SECRET', 'WHATSAPP_APP_SECRET', 'WHATSAPP_WEBHOOK_VERIFY_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_TEST_ALLOWLIST', 'VERCEL_ENV']) delete process.env[k];
  resetEnvCache();
});

const NO_QUIET = { start: '00:00', end: '00:00' };
async function settings(whatsapp: Partial<typeof SETTINGS_DEFAULTS.whatsapp> = {}) {
  await StoreSettingsModel.updateOne(
    { _id: 'store' },
    { $set: { whatsapp: { ...SETTINGS_DEFAULTS.whatsapp, enabled: true, quietHours: NO_QUIET, supportPhone: '+91 98200 41234', ...whatsapp } } },
    { upsert: true }
  );
  invalidateStoreSettings();
}

beforeEach(async () => {
  await db.reset();
  await StoreSettingsModel.create({ ...SETTINGS_DEFAULTS, _id: 'store', timezone: TZ, rental: { ...SETTINGS_DEFAULTS.rental, lateFee: { type: 'per_day_flat', value: 50_000, graceDays: 0 } } });
  await settings();
  setObjectStore(memoryStore());
  sent.length = 0;
  calls = 0;
  uploads = 0;
  mode = 'ok';
  delayMs = 0;
  providerName = 'test';
  delete process.env.WHATSAPP_TEST_ALLOWLIST;
  delete process.env.VERCEL_ENV;
  resetEnvCache();
});

/* ---------- helpers ---------- */

type Handler = (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;
function call(handler: Handler, path: string, opts: { method?: string; user?: UserActor; body?: unknown; params?: Record<string, string>; headers?: Record<string, string>; key?: string | boolean } = {}) {
  const method = opts.method ?? (opts.body === undefined ? 'GET' : 'POST');
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.key) headers['idempotency-key'] = typeof opts.key === 'string' ? opts.key : randomUUID();
  return handler(request(path, { method, user: opts.user, body: opts.body, headers }), { params: Promise.resolve(opts.params ?? {}) });
}
const json = (handler: Handler, path: string, opts: Parameters<typeof call>[2] = {}) => call(handler, path, opts).then(read);

let seq = 0;
async function makeProduct() {
  seq += 1;
  const category = await Category.create({ name: `Cat ${seq}` });
  const p = await Product.create({
    name: `Ivory lace gown ${seq}`, sku: `SKU-${seq}`, category: category._id, tracking: 'unique', stockQty: 1, usableQty: 1,
    sellable: true, rentable: true, salePrice: 500_000, rentalPrice: RENT, rentalPriceUnit: 'per_rental', depositAmount: 200_000, bufferDays: 2, status: 'active',
  });
  return String(p._id);
}

async function makeCustomer(opts: { consent?: boolean; phone?: string; name?: string; email?: string } = {}) {
  const _id = new mongoose.Types.ObjectId();
  const id = String(_id);
  const phone = opts.phone ?? `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await Customer.create({
    _id,
    name: opts.name ?? 'Ananya Sharma',
    phoneEnc: sealField(id, 'phone', phone),
    phoneIndex: phoneIndexOf(phone),
    ...(opts.email ? { emailEnc: sealField(id, 'email', opts.email) } : {}),
    ...(opts.consent === false ? {} : { notifications: { whatsapp: { optIn: true, optInAt: new Date(), optInSource: 'pos', status: 'ok' } } }),
  });
  return { id, phone };
}

const rentalLine = (productId: string, startDate: string, endDate: string) => ({ type: 'rental' as const, productId, qty: 1, startDate, endDate });

async function rent(customerId: string, start: string, end: string, over: Record<string, unknown> = {}, user: UserActor = staff) {
  const productId = await makeProduct();
  const r = await json(ordersPost, '/api/orders', { user, body: { customerId, lines: [rentalLine(productId, start, end)], payments: [], termsAccepted: true, ...over }, key: true });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { orderId: r.body.rental.order.id as string, bookingId: r.body.rental.booking.id as string };
}
const step = async (h: Handler, id: string, body: unknown, user: UserActor = staff) => {
  const r = await json(h, '/', { method: 'POST', user, params: { id }, body, key: true });
  assert.ok(r.status < 300, JSON.stringify(r.body));
  return r.body;
};
const paidUp = { checklist: { idChecked: true }, payments: [{ kind: 'rental', method: 'Cash', amount: RENT }, { kind: 'deposit', method: 'Cash', amount: 200_000 }] };
const one = async (filter: Record<string, unknown>) => (await Notification.findOne(filter).lean())!;
const param = (n: { params?: { key: string; value: string }[] | null }, key: string) => n.params?.find((p) => p.key === key)?.value;

function signed(body: unknown, secret = APP_SECRET) {
  const raw = JSON.stringify(body);
  return { raw, signature: `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}` };
}
async function webhook(body: unknown, secret = APP_SECRET) {
  const { raw, signature } = signed(body, secret);
  return read(await webhookPost(request('/api/webhooks/whatsapp', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': signature }, origin: null })));
}
const statusUpdate = (statuses: unknown[]) => ({ object: 'whatsapp_business_account', entry: [{ id: 'waba', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '1234567890' }, statuses } }] }] });
const inbound = (messages: unknown[]) => ({ object: 'whatsapp_business_account', entry: [{ id: 'waba', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '1234567890' }, messages } }] }] });

/* ---------- the bill ---------- */

describe('the bill after checkout', () => {
  test('goes with the invoice PDF and exactly the invoice’s amounts, once, in E.164', async () => {
    const c = await makeCustomer({ phone: '98201 23456' });
    const { orderId, bookingId } = await rent(c.id, addDays(today(), 3), addDays(today(), 5), { payments: [{ kind: 'rental', method: 'UPI', amount: 100_000 }, { kind: 'deposit', method: 'UPI', amount: 200_000 }] });
    const n = await one({ type: 'rental_bill', bookingId });
    assert.equal(n.status, 'sent', JSON.stringify(n.lastError));
    assert.equal(sent.length, 1);
    const msg = sent[0]!;
    assert.equal(msg.to, '+919820123456');
    assert.equal(msg.template, 'bv_rental_bill');
    assert.ok(msg.document?.mediaId, 'the PDF is the header');
    assert.match(n.filename!, /^Invoice-BK-\d{4}-\d{6}\.pdf$/);
    assert.equal(n.phoneLast4, '3456');
    assert.ok(!JSON.stringify(n).includes('9820123456'), 'the number is never stored in the outbox');

    // The amounts of the PDF (the same invoice model the document is drawn from).
    const [detail, order] = await Promise.all([bookingDetail(bookingId), orderDto(orderId)]);
    const inv = rentalInvoice(detail.booking, detail.payments, detail.returns, order).totals;
    const fmt = (m: number) => formatMoney(m, { currency: 'INR', currencyMinorDigits: 2, locale: 'en-IN' });
    assert.deepEqual(
      { total: n.amounts.total, paid: n.amounts.paid, balanceDue: n.amounts.balanceDue, deposit: n.amounts.deposit },
      { total: inv.charges, paid: inv.paid, balanceDue: inv.balanceDue, deposit: inv.depositDue }
    );
    assert.equal(param(n, 'total'), fmt(inv.charges));
    assert.equal(param(n, 'paid'), fmt(100_000));
    assert.equal(param(n, 'balanceDue'), fmt(inv.balanceDue));
    assert.equal(param(n, 'lateFeePerDay'), fmt(50_000));
    assert.deepEqual(msg.bodyParams, n.params!.map((p: { value: string }) => p.value));
    assert.equal(await AuditLog.countDocuments({ action: 'notification.bill_sent', entityId: bookingId }), 1);

    // A second cron run and a second after() send nothing more.
    await drainQueue();
    await sendNow([String(n._id)]);
    assert.equal(sent.length, 1);
  });

  test('a sale bill and a rental bill from one mixed checkout; a replayed checkout queues nothing new', async () => {
    const c = await makeCustomer();
    const [saleProduct, rentProduct] = [await makeProduct(), await makeProduct()];
    const key = randomUUID();
    const body = { customerId: c.id, lines: [{ type: 'sale', productId: saleProduct, qty: 1 }, rentalLine(rentProduct, addDays(today(), 2), addDays(today(), 3))], payments: [{ kind: 'sale', method: 'Cash', amount: 500_000 }], termsAccepted: true };
    for (let i = 0; i < 2; i++) assert.equal((await json(ordersPost, '/api/orders', { user: staff, body, key })).status, 201);
    assert.deepEqual((await Notification.find({}).lean()).map((n) => n.type).sort(), ['rental_bill', 'sale_bill']);
    assert.deepEqual(sent.map((m) => m.template).sort(), ['bv_rental_bill', 'bv_sale_bill']);
  });

  test('checkout is fast and succeeds while WhatsApp is down; the bill goes once it recovers', async () => {
    mode = 'retry';
    delayMs = 50;
    const c = await makeCustomer();
    const started = Date.now();
    const { bookingId } = await rent(c.id, addDays(today(), 2), addDays(today(), 3));
    assert.ok(Date.now() - started < 10_000);
    let n = await one({ bookingId });
    assert.equal(n.status, 'queued');
    assert.equal(n.lastError!.code, '131016');
    assert.ok(n.nextAttemptAt > new Date(), 'backs off before the next try');

    mode = 'ok';
    delayMs = 0;
    await drainQueue(new Date(Date.now() + 2 * 60_000));
    n = await one({ bookingId });
    assert.equal(n.status, 'sent');
    assert.equal(n.attempts, 2);
    assert.equal(sent.length, 1);
  });

  test('a permanent error fails at once with plain words and is not retried; an unknown number marks the customer', async () => {
    mode = 'permanent';
    const c = await makeCustomer();
    const { bookingId } = await rent(c.id, addDays(today(), 2), addDays(today(), 3));
    assert.equal((await one({ bookingId })).status, 'failed');
    await drainQueue(new Date(Date.now() + 3_600_000));
    assert.equal(calls, 1);

    mode = 'unreachable';
    const d = await makeCustomer();
    await rent(d.id, addDays(today(), 2), addDays(today(), 3));
    assert.equal((await Customer.findById(d.id).lean())!.notifications!.whatsapp!.status, 'unreachable');
    const list = await json(notificationsGet, '/api/notifications?status=failed', { user: staff });
    assert.ok(list.body.items.some((x: { error?: { text: string } }) => /isn’t on WhatsApp/.test(x.error?.text ?? '')));
  });
});

/* ---------- never twice ---------- */

describe('never the same message twice', () => {
  test('two cron runs in parallel send each queued message exactly once', async () => {
    mode = 'retry';
    const customers = await Promise.all(Array.from({ length: 6 }, () => makeCustomer()));
    for (const c of customers) await rent(c.id, addDays(today(), 2), addDays(today(), 3));
    assert.equal(sent.length, 0);
    mode = 'ok';
    delayMs = 20;
    const later = new Date(Date.now() + 2 * 60_000);
    const auth = { headers: { authorization: `Bearer ${SECRET}` } };
    await Promise.all([drainQueue(later), drainQueue(later), drainQueue(later)]);
    assert.equal(sent.length, 6);
    assert.equal(new Set(sent.map((m) => m.to)).size, 6);
    assert.equal((await json(cronNotificationsPost, '/api/cron/notifications', auth)).status, 200);
    assert.equal(sent.length, 6);
  });

  test('a timeout is never retried blindly: the status webhook settles it, or it fails for staff to check', async () => {
    mode = 'unknown';
    const c = await makeCustomer();
    const { bookingId } = await rent(c.id, addDays(today(), 2), addDays(today(), 3));
    let n = await one({ bookingId });
    assert.equal(n.status, 'sending');
    assert.ok(n.unknownOutcomeUntil);
    mode = 'ok';
    await drainQueue(new Date(Date.now() + 5 * 60_000));
    assert.equal(calls, 1, 'not sent again while the outcome is unknown');

    // Meta had it: the status webhook carries our id back, and the message is adopted.
    const r = await webhook(statusUpdate([{ id: 'wamid.ADOPTED', status: 'delivered', timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: '919800000000', biz_opaque_callback_data: String(n._id) }]));
    assert.equal(r.status, 200);
    n = await one({ bookingId });
    assert.equal(n.status, 'delivered');
    assert.equal(n.providerMessageId, 'wamid.ADOPTED');

    // Another timeout with no webhook: after the hold it fails, still never resent.
    mode = 'unknown';
    const d = await makeCustomer();
    const second = await rent(d.id, addDays(today(), 2), addDays(today(), 3));
    mode = 'ok';
    const res = await drainQueue(new Date(Date.now() + UNKNOWN_HOLD_MS + 60_000));
    assert.equal(res.expired, 1);
    const failed = await one({ bookingId: second.bookingId });
    assert.equal(failed.status, 'failed');
    assert.equal(failed.lastError!.code, 'unknown_outcome');
    assert.equal(calls, 2);
  });

  test('Resend: a double click is one message; a second resend while one waits is refused; staff may resend', async () => {
    const c = await makeCustomer();
    const { bookingId } = await rent(c.id, addDays(today(), 2), addDays(today(), 3));
    const n = await one({ bookingId });
    mode = 'retry';
    const key = randomUUID();
    const [a, b] = await Promise.all([json(resendPost, '/', { user: staff, params: { id: String(n._id) }, key }), json(resendPost, '/', { user: staff, params: { id: String(n._id) }, key })]);
    assert.ok([a.status, b.status].every((s) => s === 201 || s === 409), `${a.status} ${b.status}`);
    assert.equal(await Notification.countDocuments({ resendOf: n._id }), 1, 'one resend per key');
    const again = await json(resendPost, '/', { user: staff, params: { id: String(n._id) }, key: true });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.details.reason, 'already_queued');
    assert.equal(await AuditLog.countDocuments({ action: 'notification.resend' }), 1);
  });
});

/* ---------- consent ---------- */

describe('consent', () => {
  test('no consent, no message (and no email unless the fallback is on)', async () => {
    const c = await makeCustomer({ consent: false, email: 'a@example.com' });
    const { bookingId } = await rent(c.id, addDays(today(), 2), addDays(today(), 3));
    assert.equal((await one({ bookingId })).status, 'skipped_no_consent');
    assert.equal(calls, 0);
    assert.equal(await EmailLog.countDocuments({}), 0);

    await settings({ emailFallback: true });
    const second = await rent(c.id, addDays(today(), 5), addDays(today(), 6));
    const n = await one({ bookingId: second.bookingId });
    assert.equal(n.status, 'skipped_no_consent');
    assert.equal(n.emailFallback!.status, 'sent');
    assert.equal(await EmailLog.countDocuments({ dedupeKey: `fallback:${String(n._id)}` }), 1);
  });

  test('consent at the till is recorded with the order: source, staff, a separate number; audited without the number', async () => {
    const c = await makeCustomer({ consent: false });
    const productId = await makeProduct();
    const body = { customerId: c.id, lines: [rentalLine(productId, addDays(today(), 2), addDays(today(), 3))], payments: [], termsAccepted: true, whatsapp: { optIn: true, phone: '+44 7911 123456' } };
    assert.equal((await json(ordersPost, '/api/orders', { user: staff, body, key: true })).status, 201);
    const wa = (await Customer.findById(c.id).lean())!.notifications!.whatsapp!;
    assert.equal(wa.optIn, true);
    assert.equal(wa.optInSource, 'pos');
    assert.equal(String(wa.optInBy), staff.id);
    assert.ok(wa.phoneEnc && !wa.phoneEnc.includes('7911'));
    assert.equal(sent[0]!.to, '+447911123456');
    const audit = await AuditLog.findOne({ action: 'customer.whatsapp.opt_in' }).lean();
    assert.equal((audit!.after as { phoneLast4: string }).phoneLast4, '3456');
    assert.ok(!JSON.stringify(audit).includes('7911123456'));
  });

  test('POST /api/customers/[id]/whatsapp refuses a number WhatsApp can’t use and opts out on request', async () => {
    const c = await makeCustomer({ consent: false });
    const bad = await json(consentPost, '/', { user: staff, params: { id: c.id }, body: { optIn: true, phone: '12345 67' } });
    assert.equal(bad.status, 400);
    const ok = await json(consentPost, '/', { user: staff, params: { id: c.id }, body: { optIn: true } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.customer.whatsapp.optIn, true);
    const off = await json(consentPost, '/', { user: staff, params: { id: c.id }, body: { optIn: false } });
    assert.equal(off.body.customer.whatsapp.optIn, false);
    assert.equal(off.body.customer.whatsapp.optOutReason, 'staff');
  });

  test('STOP opts the customer out at once and cancels their queued messages; other replies are kept for staff', async () => {
    mode = 'retry';
    const c = await makeCustomer({ phone: '98201 11111' });
    const { bookingId } = await rent(c.id, addDays(today(), 2), addDays(today(), 3));
    assert.equal((await one({ bookingId })).status, 'queued');

    const hello = { from: '919820111111', id: 'wamid.IN1', timestamp: '1765000000', type: 'text', text: { body: 'Can I pick up at 5?' } };
    assert.equal((await webhook(inbound([hello]))).status, 200);
    assert.equal((await webhook(inbound([hello]))).status, 200, 'a redelivered webhook is fine');
    assert.equal(await WhatsAppInbound.countDocuments({}), 1);
    const replies = await json(messagesGet, '/', { user: staff, params: { id: bookingId } });
    assert.equal(replies.body.replies[0].text, 'Can I pick up at 5?');

    const r = await webhook(inbound([{ from: '919820111111', id: 'wamid.IN2', timestamp: '1765000100', type: 'text', text: { body: '  stop ' } }]));
    assert.equal(r.body.optOuts, 1);
    const wa = (await Customer.findById(c.id).lean())!.notifications!.whatsapp!;
    assert.equal(wa.optIn, false);
    assert.equal(wa.optOutReason, 'customer_stop');
    assert.equal((await one({ bookingId })).status, 'cancelled');
    mode = 'ok';
    await drainQueue(new Date(Date.now() + 3_600_000));
    assert.equal(sent.length, 0);
    assert.equal(await AuditLog.countDocuments({ action: 'customer.whatsapp.opt_out' }), 1);
  });

  test('outside Vercel production a real send only reaches the allowlist', async () => {
    providerName = 'meta';
    process.env.WHATSAPP_TEST_ALLOWLIST = '+919820123456';
    resetEnvCache();
    const listed = await makeCustomer({ phone: '9820123456' });
    const other = await makeCustomer({ phone: '9820199999' });
    const a = await rent(listed.id, addDays(today(), 2), addDays(today(), 3));
    const b = await rent(other.id, addDays(today(), 2), addDays(today(), 3));
    assert.equal((await one({ bookingId: a.bookingId })).status, 'sent');
    assert.equal((await one({ bookingId: b.bookingId })).status, 'skipped_not_allowed');
    assert.deepEqual(sent.map((m) => m.to), ['+919820123456']);
  });
});

/* ---------- payments and returns ---------- */

describe('payments and the return', () => {
  test('a payment says what was received and what is left; the final return sends the final bill', async () => {
    const c = await makeCustomer();
    const { orderId, bookingId } = await rent(c.id, today(), addDays(today(), 1));
    await step(paymentsPost, orderId, { bookingId, kind: 'rental', method: 'Cash', amount: 100_000 });
    const p = await one({ type: 'payment_received' });
    assert.equal(p.status, 'sent');
    assert.equal(p.amounts.amount, 100_000);
    assert.equal(p.amounts.balanceDue, RENT - 100_000);

    await step(pickupPost, bookingId, { checklist: { idChecked: true }, payments: [{ kind: 'rental', method: 'Cash', amount: RENT - 100_000 }, { kind: 'deposit', method: 'Cash', amount: 200_000 }] });
    const pickup = (await Notification.find({ type: 'payment_received' }).sort({ createdAt: 1 }).lean())[1]!;
    assert.equal(pickup.amounts.amount, RENT - 100_000 + 200_000, 'rent and deposit on one receipt: one message');

    await step(returnPost, bookingId, { returnDate: today(), lines: [{ lineIndex: 0, condition: 'good' }], depositRefund: { amount: 200_000, method: 'Cash' } });
    const done = await one({ type: 'return_completed' });
    assert.equal(done.status, 'sent');
    assert.equal(done.amounts.depositRefunded, 200_000);
    assert.equal(done.amounts.finalBalance, 0);
    assert.match(done.filename!, /^Final-bill-/);
  });
});

/* ---------- reminders ---------- */

describe('reminders', () => {
  test('pickup and return reminders: at 10:00 store time the day before, once however often the cron runs', async () => {
    const c = await makeCustomer();
    const pick = await rent(c.id, addDays(today(), 1), addDays(today(), 2));
    const back = await rent(c.id, today(), addDays(today(), 1));
    await step(pickupPost, back.bookingId, paidUp);
    const auth = { headers: { authorization: `Bearer ${SECRET}` } };
    await Promise.all([json(cronRemindersPost, '/api/cron/reminders', auth), json(cronRemindersPost, '/api/cron/reminders', auth), createDueReminders()]);
    const reminders = await Notification.find({ type: { $in: ['pickup_reminder', 'return_reminder'] } }).lean();
    assert.equal(reminders.length, 2);
    const ten = storeTime(10);
    for (const r of reminders) assert.equal(r.scheduledFor.toISOString(), ten.toISOString());
    assert.equal((await one({ type: 'pickup_reminder' })).bookingId!.toString(), pick.bookingId);

    // Due at ten: nothing goes before, each goes once after.
    const before10 = await drainQueue(storeTime(9));
    assert.equal(before10.processed, 0);
    await drainQueue(storeTime(10.5));
    await drainQueue(storeTime(11));
    assert.equal(sent.filter((m) => m.template === 'bv_pickup_reminder').length, 1);
    assert.equal(sent.filter((m) => m.template === 'bv_return_reminder').length, 1);
  });

  test('quiet hours hold a message until they end, without using up an attempt', async () => {
    await settings({ quietHours: { start: '21:00', end: '09:00' } });
    mode = 'retry';
    const c = await makeCustomer();
    const { bookingId } = await rent(c.id, addDays(today(), 3), addDays(today(), 4));
    mode = 'ok';
    const night = storeTime(22);
    const r = await drainQueue(night);
    assert.equal(r.outcomes.deferred, 1);
    const n = await one({ bookingId });
    assert.equal(n.status, 'queued');
    assert.equal(n.nextAttemptAt.toISOString(), storeTime(9, addDays(today(), 1)).toISOString());
    assert.equal(n.attempts, 1, 'the deferral is not counted');
    assert.equal(sent.length, 0);
    await drainQueue(storeTime(9.25, addDays(today(), 1)));
    assert.equal(sent.length, 1);
  });

  test('overdue: daily with the late fees of that day, then stops when the items come back', async () => {
    const c = await makeCustomer();
    const late = await rent(c.id, addDays(today(), -3), addDays(today(), -2), { backdateReason: 'Entered late' }, admin);
    await step(pickupPost, late.bookingId, paidUp, admin);
    await createDueReminders(storeTime(8));
    const n = await one({ type: 'overdue_reminder' });
    assert.equal(n.dedupeKey, `overdue:${late.bookingId}:${today()}`);
    await drainQueue(storeTime(10.5));
    const s = await one({ _id: n._id });
    assert.equal(s.status, 'sent');
    assert.equal(param(s, 'daysLate'), '2');
    assert.equal(s.amounts.lateFeesSoFar, 2 * 50_000);
    assert.equal(s.amounts.totalDueNow, 2 * 50_000);
    // Again today: nothing new.
    await createDueReminders(storeTime(12));
    assert.equal(await Notification.countDocuments({ type: 'overdue_reminder' }), 1);

    // Back: tomorrow's reminder is never made, and a queued one is dropped as stale.
    await Notification.create({ type: 'overdue_reminder', dedupeKey: `overdue:${late.bookingId}:x`, bookingId: late.bookingId, orderId: late.orderId, customerId: c.id, status: 'queued', scheduledFor: new Date(), nextAttemptAt: new Date() });
    await step(returnPost, late.bookingId, { returnDate: today(), lines: [{ lineIndex: 0, condition: 'good' }], depositRefund: { amount: 100_000, method: 'Cash' }, adjustReason: 'Kept the late fees' }, admin);
    await drainQueue(storeTime(13));
    assert.equal((await one({ dedupeKey: `overdue:${late.bookingId}:x` })).status, 'cancelled');
    await createDueReminders(storeTime(10, addDays(today(), 1)));
    assert.equal(await Notification.countDocuments({ type: 'overdue_reminder' }), 2);
  });
});

/* ---------- webhook ---------- */

describe('the webhook', () => {
  test('a missing or wrong signature is 401 and changes nothing', async () => {
    const c = await makeCustomer();
    const { bookingId } = await rent(c.id, addDays(today(), 2), addDays(today(), 3));
    const n = await one({ bookingId });
    const body = statusUpdate([{ id: n.providerMessageId, status: 'read', timestamp: '1765000000' }]);
    assert.equal((await webhook(body, 'not-the-secret')).status, 401);
    const unsigned = await read(await webhookPost(request('/api/webhooks/whatsapp', { method: 'POST', body: JSON.stringify(body), origin: null })));
    assert.equal(unsigned.status, 401);
    assert.equal((await one({ bookingId })).status, 'sent');
  });

  test('statuses only move forward, and a failure after sent is recorded with its code', async () => {
    const c = await makeCustomer();
    const { bookingId } = await rent(c.id, addDays(today(), 2), addDays(today(), 3));
    const id = (await one({ bookingId })).providerMessageId!;
    const ts = (s: number) => String(1765000000 + s);
    await webhook(statusUpdate([{ id, status: 'read', timestamp: ts(20), pricing: { billable: true, pricing_model: 'PMP', category: 'utility', type: 'regular' } }]));
    await webhook(statusUpdate([{ id, status: 'delivered', timestamp: ts(10) }]));
    await webhook(statusUpdate([{ id, status: 'sent', timestamp: ts(5) }]));
    await webhook(statusUpdate([{ id, status: 'failed', timestamp: ts(30), errors: [{ code: 131026, title: 'Undeliverable' }] }]));
    const n = await one({ bookingId });
    assert.equal(n.status, 'read');
    assert.ok(n.readAt && n.deliveredAt, 'each moment kept for the timeline');
    assert.equal(n.pricing!.category, 'utility');

    const d = await makeCustomer();
    const other = await rent(d.id, addDays(today(), 2), addDays(today(), 3));
    const id2 = (await one({ bookingId: other.bookingId })).providerMessageId!;
    await webhook(statusUpdate([{ id: id2, status: 'failed', timestamp: ts(1), errors: [{ code: 131026, title: 'Undeliverable' }] }]));
    const f = await one({ bookingId: other.bookingId });
    assert.equal(f.status, 'failed');
    assert.equal(f.lastError!.code, '131026');
    assert.equal((await Customer.findById(d.id).lean())!.notifications!.whatsapp!.status, 'unreachable');
  });

  test('GET answers the challenge only for the right verify token', async () => {
    const ok = await webhookGet(request(`/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=1158201444`));
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), '1158201444');
    const bad = await webhookGet(request('/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1'));
    assert.equal(bad.status, 403);
  });
});

/* ---------- permissions ---------- */

describe('permissions on every new route', () => {
  test('nobody, Staff, Admin, the cron and a kiosk', async () => {
    await User.create({ _id: admin.id, name: 'Ada Admin', email: 'ada@example.com', role: 'admin', status: 'active', phone: '+919820100000' });
    const c = await makeCustomer();
    const { bookingId } = await rent(c.id, addDays(today(), 2), addDays(today(), 3));
    const n = await one({ bookingId });
    const id = String(n._id);
    // Anonymous: every route but the webhook handshake is refused.
    for (const [h, path, params, body] of [
      [notificationsGet, '/api/notifications', {}, undefined],
      [statsGet, '/api/notifications/stats', {}, undefined],
      [messagesGet, '/', { id: bookingId }, undefined],
      [resendPost, '/', { id }, {}],
      [testPost, '/api/notifications/test', {}, {}],
      [consentPost, '/', { id: c.id }, { optIn: true }],
    ] as [Handler, string, Record<string, string>, unknown][]) {
      assert.equal((await json(h, path, { params, body, key: true })).status, 401, path);
      assert.equal((await call(h, path, { params, body, key: true, headers: { cookie: 'tbv_device=nope' } })).status, 401, `${path}: a kiosk`);
    }
    assert.equal((await json(notificationsGet, '/api/notifications', { user: staff })).status, 200);
    assert.equal((await json(statsGet, '/api/notifications/stats', { user: staff })).status, 200);
    assert.equal((await json(messagesGet, '/', { user: staff, params: { id: bookingId } })).status, 200);
    // The test message: Admin only, with a step-up.
    assert.equal((await json(testPost, '/api/notifications/test', { user: staff, body: {} })).status, 403);
    assert.equal((await json(testPost, '/api/notifications/test', { user: admin, body: {} })).body.error.code, 'STEP_UP_REQUIRED');
    const t = await json(testPost, '/api/notifications/test', { user: steppedUp(admin), body: {} });
    assert.equal(t.body.status, 'sent');
    assert.equal(t.body.phoneLast4, '0000');
    // The cron routes take only the secret.
    assert.equal((await json(cronNotificationsGet, '/api/cron/notifications', { user: admin })).status, 401);
    assert.equal((await json(cronRemindersPost, '/api/cron/reminders', { user: admin })).status, 401);
  });
});
