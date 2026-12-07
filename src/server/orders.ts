import 'server-only';
import { Types, type ClientSession } from 'mongoose';
import { DEPOSIT_OFFSET_METHOD } from '@/lib/booking-constants';
import { toStoreDay } from '@/lib/dates';
import { Booking } from '@/models/Booking';
import { Order } from '@/models/Order';
import { Payment } from '@/models/Payment';
import type { OrderDTO, PaymentDTO, ReceiptDTO } from '@/services/types';
import type { orderPaymentSchema, refundSchema, voidSchema } from '@/validators/booking';
import type { z } from 'zod';
import type { UserActor } from './actor';
import type { AuditEntry } from './audit';
import { loadOrderLedger, moneyBook } from './booking-money';
import { bookingDetail, orderDto, orderPayments } from './booking-views';
import { withTransaction } from './db';
import { ApiFailure, failures } from './errors';
import { checkMethod, lockOrder, opKeyOf, postPayments, refreshOrderStatus } from './ledger';
import { dedupeKeys, enqueue } from './notifications/outbox';
import { getStoreSettings } from './settings';

/*
 * Money on an order after checkout (B5): a payment (Staff), a refund and a void (Admin, step-up
 * at the route). Each runs in one transaction behind the order lock (ledger.ts), so two payments
 * can't both fit under the same balance and two refunds can't both fit under what was paid.
 * Payments are appended, never edited; the order's status is re-derived from the ledger.
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;
type Ctx = { actor: UserActor; audit: Audit; idempotencyKey?: string };

async function context() {
  const settings = await getStoreSettings({ fresh: true });
  return { settings, today: toStoreDay(new Date(), settings.timezone) };
}

/** A booking of this order, or the rental order's own one when none is named (D-191). */
async function bookingOf(order: { kind: string; bookingIds: Types.ObjectId[] }, bookingId: string | undefined, session: ClientSession) {
  const id = bookingId ?? (order.kind === 'rental' ? String(order.bookingIds[0] ?? '') : undefined);
  if (!id) return undefined;
  if (!order.bookingIds.some((b) => String(b) === id)) throw failures.notFound('That booking');
  const b = await Booking.findById(id, { status: 1, bookingNumber: 1 }).session(session).lean<{ _id: Types.ObjectId; status: string; bookingNumber: string }>();
  if (!b) throw failures.notFound('That booking');
  return b;
}

async function paymentById(orderId: string, paymentId: Types.ObjectId | undefined): Promise<PaymentDTO> {
  const all = await orderPayments(orderId);
  const p = paymentId ? all.find((x) => x.id === String(paymentId)) : all[all.length - 1];
  if (!p) throw failures.notFound('That payment');
  return p;
}

/** POST /api/orders/[id]/payments */
export async function addOrderPayment(id: string, data: z.output<typeof orderPaymentSchema>, ctx: Ctx): Promise<{ payment: PaymentDTO; balanceDue: number; receipt?: ReceiptDTO }> {
  const { settings, today } = await context();
  const done = await withTransaction(async (session) => {
    const order = await lockOrder(id, opKeyOf(ctx.actor.id, ctx.idempotencyKey), session);
    if (order.replayed) return { replayed: true as const };
    if (order.status === 'void') throw new ApiFailure('INVALID_TRANSITION', 'This bill is void.', { from: 'void', action: 'payment' });
    checkMethod(data.method, settings);
    const b = await bookingOf(order, data.bookingId, session);
    if (b?.status === 'cancelled') throw new ApiFailure('INVALID_TRANSITION', 'This booking is cancelled.', { from: b.status, action: 'payment' });
    if (data.kind === 'deposit' && !b) throw new ApiFailure('VALIDATION_FAILED', 'A deposit belongs to a booking.', { issues: [{ code: 'custom', path: ['kind'], message: 'A deposit belongs to a booking.' }] });

    const ledger = await loadOrderLedger([order._id], { session });
    const money = moneyBook(ledger);
    const bt = b ? money.booking(ledger.bookings.find((x) => String(x._id) === String(b._id))!) : undefined;
    // Deposits are their own balance; everything else pays the booking's (or the order's) charges.
    const due = data.kind === 'deposit' ? Math.max(0, bt!.depositDue - bt!.depositHeld) : bt ? bt.balanceDue : money.order(ledger.orders[0]!).balanceDue;
    if (data.amount > due) throw new ApiFailure('PAYMENT_EXCEEDS_BALANCE', due === 0 ? 'Nothing is due.' : 'That’s more than what’s due.', { balanceDue: due });

    const posted = await postPayments(
      { orderId: order._id, ...(b ? { bookingId: b._id, bookingNumber: b.bookingNumber } : {}) },
      [{ kind: data.kind, direction: 'in', amount: data.amount, method: data.method, reference: data.reference }],
      { actorId: ctx.actor.id, settings, today, session, audit: ctx.audit }
    );
    await refreshOrderStatus(order._id, session);
    // "Payment received" on WhatsApp for a booking's payment (docs/whatsapp), sent after the response.
    if (b && posted.ids[0]) {
      await enqueue([{ type: 'payment_received', dedupeKey: dedupeKeys.payment(posted.ids[0]), paymentId: posted.ids[0], orderId: order._id, bookingId: b._id, customerId: order.customerId }], { session });
    }
    return { replayed: false as const, paymentId: posted.ids[0], receiptId: posted.receiptId, bookingId: b?._id };
  });

  const bookingId = done.replayed ? undefined : done.bookingId;
  const detail = bookingId ? await bookingDetail(String(bookingId), done.replayed || !done.receiptId ? {} : { receiptId: done.receiptId }) : undefined;
  const order = await orderDto(id);
  return {
    payment: await paymentById(id, done.replayed ? undefined : done.paymentId),
    balanceDue: detail ? detail.booking.balanceDue : order.balanceDue,
    ...(detail?.receipt ? { receipt: detail.receipt } : {}),
  };
}

/** POST /api/orders/[id]/refunds (Admin, step-up): a refund, or a deposit refund outside a return. */
export async function refundOrder(id: string, data: z.output<typeof refundSchema>, ctx: Ctx): Promise<{ payment: PaymentDTO; order: OrderDTO }> {
  const { settings, today } = await context();
  const done = await withTransaction(async (session) => {
    const order = await lockOrder(id, opKeyOf(ctx.actor.id, ctx.idempotencyKey), session);
    if (order.replayed) return undefined;
    checkMethod(data.method, settings);
    const b = data.bookingId ? await bookingOf(order, data.bookingId, session) : undefined;
    const ledger = await loadOrderLedger([order._id], { session });
    if (data.kind === 'deposit_refund') {
      const row = b ? ledger.bookings.find((x) => String(x._id) === String(b._id)) : undefined;
      const held = row ? moneyBook(ledger).booking(row).depositHeld : 0;
      if (data.amount > held) throw new ApiFailure('DEPOSIT_REFUND_EXCEEDS_HELD', 'That’s more than the deposit held.', { held });
    } else {
      // What came in for charges (not deposits, not deposit offsets), less what already went back.
      const ps = ledger.payments.filter((p) => (b ? String(p.bookingId) === String(b._id) : true) && p.method !== DEPOSIT_OFFSET_METHOD);
      const refundable = ps.filter((p) => p.direction === 'in' && p.kind !== 'deposit').reduce((n, p) => n + p.amount, 0) - ps.filter((p) => p.kind === 'refund').reduce((n, p) => n + p.amount, 0);
      if (data.amount > refundable) throw new ApiFailure('REFUND_EXCEEDS_PAID', 'That’s more than the customer paid.', { refundable: Math.max(0, refundable) });
    }
    const posted = await postPayments(
      { orderId: order._id, ...(b ? { bookingId: b._id } : {}) },
      [{ kind: data.kind, direction: 'out', amount: data.amount, method: data.method, note: data.reason }],
      { actorId: ctx.actor.id, settings, today, session, audit: ctx.audit, reason: data.reason }
    );
    await refreshOrderStatus(order._id, session);
    return posted.ids[0];
  });
  return { payment: await paymentById(id, done), order: await orderDto(id) };
}

/**
 * POST /api/orders/[id]/void (E26, Admin, step-up, no UI): the number is kept and the bill marked
 * VOID; its reserved bookings are cancelled (their dates free at once). Refunds stay explicit. A
 * bill whose items are out or back can't be voided: return or refund those instead.
 */
export async function voidOrder(id: string, data: z.output<typeof voidSchema>, ctx: Ctx): Promise<{ order: OrderDTO }> {
  await withTransaction(async (session) => {
    const order = await lockOrder(id, opKeyOf(ctx.actor.id, ctx.idempotencyKey), session);
    if (order.replayed) return;
    if (order.status === 'void') throw new ApiFailure('INVALID_TRANSITION', 'This bill is already void.', { from: 'void', action: 'void' });
    const bookings = await Booking.find({ orderId: order._id }).session(session);
    const busy = bookings.find((b) => b.status !== 'reserved' && b.status !== 'cancelled');
    if (busy) throw new ApiFailure('INVALID_TRANSITION', 'Items on this bill are out or back already. Process the return or a refund instead.', { from: busy.status, action: 'void' });
    const me = new Types.ObjectId(ctx.actor.id);
    for (const b of bookings) {
      if (b.status !== 'reserved') continue;
      b.status = 'cancelled';
      b.cancellation = { at: new Date(), by: me, reason: 'store_error', note: `Bill void: ${data.reason}` };
      await b.save({ session });
      await ctx.audit({ action: 'booking.cancel', entity: 'booking', entityId: String(b._id), before: { status: 'reserved' }, after: { status: 'cancelled' }, reason: `Bill void: ${data.reason}` }, { session });
      await enqueue([{ type: 'booking_cancelled', dedupeKey: dedupeKeys.cancelled(b._id), bookingId: b._id, orderId: order._id, customerId: b.customerId }], { session });
    }
    await Order.updateOne({ _id: order._id }, { $set: { status: 'void', void: { at: new Date(), by: me, reason: data.reason } } }, { session });
    const paid = await Payment.countDocuments({ orderId: order._id }).session(session);
    await ctx.audit({ action: 'order.void', entity: 'order', entityId: id, before: { status: order.status }, after: { status: 'void', number: order.number, payments: paid }, reason: data.reason }, { session });
  });
  return { order: await orderDto(id) };
}
