import 'server-only';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { DEPOSIT_OFFSET_METHOD } from '@/lib/booking-constants';
import type { OrderStatus } from '@/services/types';
import { docNumber, type DocSeries } from '@/lib/doc-numbers';
import { Counter } from '@/models/Counter';
import { Order } from '@/models/Order';
import { Payment } from '@/models/Payment';
import { Receipt } from '@/models/Receipt';
import { StoreSettingsModel } from '@/models/StoreSettings';
import type { PaymentKind } from '@/services/types';
import type { AuditEntry } from './audit';
import { loadOrderLedger, moneyBook } from './booking-money';
import { counterName, nextSeq } from './counters';
import { ApiFailure, failures } from './errors';
import type { StoredSettings } from './settings';

/*
 * The payments ledger (B5). Payments are append-only rows (D-19): money in or out, never edited;
 * every balance, `paid` and order status is derived from them (booking-money.ts). Everything here
 * runs inside the caller's transaction, so the payments, the receipt, its counter and the audit
 * rows commit together or not at all.
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;
type Id = Types.ObjectId | string;

export interface LockedOrder {
  _id: Types.ObjectId;
  kind: 'sale' | 'rental';
  number: string;
  status: OrderStatus;
  customerId?: Types.ObjectId | null;
  bookingIds: Types.ObjectId[];
  /** This idempotency key was already applied by an earlier run (a crash after commit). */
  replayed: boolean;
}

/**
 * The order lock: the first write of every money or booking action on an order. Two actions on
 * the same order both write this document, so MongoDB aborts one with a write conflict; the
 * transaction retries and re-checks the balance or status it read (B5 concurrency design).
 * `opKey` (actor + Idempotency-Key) is recorded so a re-run after a crash can tell.
 */
export async function lockOrder(orderId: Id, opKey: string | undefined, session: ClientSession): Promise<LockedOrder> {
  const before = await Order.findOneAndUpdate(
    { _id: orderId },
    { $inc: { ledgerRev: 1 }, ...(opKey ? { $push: { opKeys: { $each: [opKey], $slice: -100 } } } : {}) },
    { session, returnDocument: 'before', projection: { kind: 1, number: 1, status: 1, customerId: 1, bookingIds: 1, opKeys: 1 } }
  ).lean<Omit<LockedOrder, 'replayed'> & { opKeys?: string[] }>();
  if (!before) throw failures.notFound('That bill');
  const { opKeys, ...order } = before;
  return { ...order, replayed: Boolean(opKey && opKeys?.includes(opKey)) };
}

/** `${actorId}:${Idempotency-Key}`, or nothing for actions without a key. */
export const opKeyOf = (actorId: string, key: string | undefined) => (key ? `${actorId}:${key}` : undefined);

/** Methods are the store's list (OQ-05); "Deposit offset" is the server's own and never accepted from input (D-151). */
export function checkMethod(method: string, settings: Pick<StoredSettings, 'paymentMethods'>) {
  if (method === DEPOSIT_OFFSET_METHOD || !settings.paymentMethods.includes(method)) {
    throw new ApiFailure('PAYMENT_METHOD_INVALID', `${method} isn’t a payment method this store takes.`);
  }
}

/**
 * The next document number in a series, issued inside the transaction (an abort doesn't burn it,
 * D-193). Counters are `<series>:<store year>` (`<series>:all` without yearly reset, D-336).
 */
export async function issueNumber(series: Exclude<DocSeries, 'invoice'>, settings: StoredSettings, today: string, session: ClientSession) {
  const year = today.slice(0, 4);
  return docNumber(settings.invoice, series, year, await nextSeq(counterName(series, year, settings.invoice.resetsYearly), session));
}

/**
 * Sale invoice numbers continue from Settings › Invoice › next number (D-18): the counter is first
 * raised to it, so an admin can move the series up, and Settings then shows the one after this.
 */
export async function issueInvoiceNumber(settings: StoredSettings, today: string, session: ClientSession) {
  const year = today.slice(0, 4);
  const name = counterName('invoice', year, settings.invoice.resetsYearly);
  await Counter.updateOne({ _id: name }, { $max: { seq: settings.invoice.nextNumber - 1 } }, { upsert: true, session });
  const seq = await nextSeq(name, session);
  await StoreSettingsModel.updateOne({ _id: 'store' }, { $max: { 'invoice.nextNumber': seq + 1 } }, { session });
  return docNumber(settings.invoice, 'invoice', year, seq);
}

export interface PaymentLine {
  kind: PaymentKind;
  direction: 'in' | 'out';
  amount: number;
  method: string;
  reference?: string;
  note?: string;
}

export interface PostedPayments {
  ids: Types.ObjectId[];
  receiptId?: Types.ObjectId;
}

/**
 * Appends payments for an order (and booking), with one receipt for the money a single action
 * took in on a booking (D-192): payments out and deposit offsets aren't billed, and with nothing
 * in there's no receipt. One `payment` / `refund` / `deposit.refund` audit row each.
 */
export async function postPayments(
  o: { orderId: Id; bookingId?: Id; bookingNumber?: string },
  lines: PaymentLine[],
  ctx: { actorId: string; settings: StoredSettings; today: string; session: ClientSession; audit: Audit; at?: Date; reason?: string }
): Promise<PostedPayments> {
  const rows = lines.filter((l) => l.amount > 0).map((l) => ({ _id: new mongoose.Types.ObjectId(), ...l }));
  if (!rows.length) return { ids: [] };
  const at = ctx.at ?? new Date();
  const billed = o.bookingId ? rows.filter((p) => p.direction === 'in' && p.method !== DEPOSIT_OFFSET_METHOD) : [];
  let receiptId: Types.ObjectId | undefined;
  if (billed.length) {
    receiptId = new mongoose.Types.ObjectId();
    const number = await issueNumber('receipt', ctx.settings, ctx.today, ctx.session);
    await Receipt.create([{ _id: receiptId, number, bookingId: o.bookingId, orderId: o.orderId, paymentIds: billed.map((p) => p._id), total: billed.reduce((n, p) => n + p.amount, 0), at, takenBy: ctx.actorId }], { session: ctx.session });
  }
  const onReceipt = new Set(billed.map((p) => String(p._id)));
  await Payment.create(
    rows.map((p) => ({
      _id: p._id,
      orderId: o.orderId,
      ...(o.bookingId ? { bookingId: o.bookingId } : {}),
      kind: p.kind,
      direction: p.direction,
      amount: p.amount,
      method: p.method,
      ...(p.reference ? { reference: p.reference } : {}),
      ...(p.note ? { note: p.note } : {}),
      takenBy: ctx.actorId,
      at,
      ...(receiptId && onReceipt.has(String(p._id)) ? { receiptId } : {}),
    })),
    { session: ctx.session, ordered: true }
  );
  for (const p of rows) {
    const action = p.direction === 'in' ? 'payment' : p.kind === 'deposit_refund' ? 'deposit.refund' : 'refund';
    await ctx.audit(
      { action, entity: 'payment', entityId: String(p._id), after: { kind: p.kind, direction: p.direction, amount: p.amount, method: p.method, orderId: String(o.orderId), ...(o.bookingId ? { bookingId: String(o.bookingId) } : {}) }, reason: p.note ?? ctx.reason },
      { session: ctx.session }
    );
  }
  return { ids: rows.map((p) => p._id), receiptId };
}

/** Order status from its ledger (never from input): paid, partly paid or nothing yet; a void order stays void. */
export async function refreshOrderStatus(orderId: Id, session: ClientSession): Promise<OrderStatus> {
  const ledger = await loadOrderLedger([orderId], { session });
  const order = ledger.orders[0];
  if (!order) throw failures.notFound('That bill');
  if (order.status === 'void') return 'void';
  const t = moneyBook(ledger).order(order);
  const status: OrderStatus = t.paid >= t.charges ? 'paid' : t.paid > 0 ? 'partially_paid' : 'open';
  if (status !== order.status) await Order.updateOne({ _id: orderId }, { $set: { status } }, { session });
  return status;
}
