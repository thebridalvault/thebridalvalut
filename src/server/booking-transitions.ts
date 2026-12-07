import 'server-only';
import { Types, type ClientSession, type HydratedDocument } from 'mongoose';
import { checkCart, type CartCheckLine, type CartCheckProduct } from '@/lib/availability';
import { DEPOSIT_OFFSET_METHOD } from '@/lib/booking-constants';
import type { BookingStatus } from '@/lib/constants';
import { addDays, dateToDay, dayToDate, diffDays, toStoreDay, type IsoDay } from '@/lib/dates';
import { allocate } from '@/lib/money';
import { extensionFeeFor, lateFeeFor, settleReturn, suggestDepositRefund } from '@/lib/billing';
import { Booking, type BookingDoc } from '@/models/Booking';
import { Product } from '@/models/Product';
import { ReturnRecord } from '@/models/ReturnRecord';
import { Upload } from '@/models/Upload';
import type { BookingDetailResponse, ExtendQuote, ReturnQuote, ReturnResult } from '@/services/types';
import type { z } from 'zod';
import type { bookingDatesSchema, cancelSchema, CompleteInput, extendSchema, pickupSchema, returnSchema } from '@/validators/booking';
import type { Actor, UserActor } from './actor';
import { writeAudit, type AuditEntry } from './audit';
import { holds } from './authorize';
import { loadOrderLedger, moneyBook } from './booking-money';
import { bookingDetail } from './booking-views';
import { withTransaction } from './db';
import { ApiFailure, failures } from './errors';
import { checkMethod, lockOrder, opKeyOf, postPayments, refreshOrderStatus, type PaymentLine } from './ledger';
import { dedupeKeys, enqueue } from './notifications/outbox';
import type { Permission } from './permissions';
import { loadBlockingBookings } from './product-availability';
import { getStoreSettings, type StoredSettings } from './settings';

/*
 * Booking transitions on the server (booking-state-machine.md §3). The table below is the only
 * place a status may change; every action:
 *   - runs in one transaction that first takes the order lock (ledger.ts: two actions on one order
 *     can't interleave, and a crash re-run finds its Idempotency-Key there),
 *   - re-reads the booking inside it and checks the `from` status (409 INVALID_TRANSITION),
 *   - for anything that moves a window later or earlier (extend, date edit, early pickup), bumps
 *     availabilityRev on the products and re-runs checkCart() on the bookings read in the
 *     transaction (TX+L): nobody can override a conflict,
 *   - recomputes every amount from the stored snapshots, the ledger and StoreSettings,
 *   - writes its audit rows in the same transaction.
 * The UI mirrors this with bookingActionState() (src/lib/booking-actions.ts) but is never the guard.
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;
type Ctx = { actor: UserActor; req: Request; audit: Audit; idempotencyKey?: string };
type BookingDocument = HydratedDocument<BookingDoc>;

export type TransitionAction = 'pickup' | 'return' | 'extend' | 'edit_dates' | 'cancel' | 'complete';

/**
 * From → to, with the route permission (B5 prompt: a server-side table). `to: null` keeps the
 * status (extend, date edit; a partial return stays picked_up until the last line is back).
 * Anything not listed is refused: nothing leaves completed or cancelled, picked_up can't be
 * cancelled, returned can't go back out.
 */
export const TRANSITIONS: Record<TransitionAction, { from: readonly BookingStatus[]; to: BookingStatus | null; permission: Permission }> = {
  pickup: { from: ['reserved'], to: 'picked_up', permission: 'bookings:pickup' },
  return: { from: ['picked_up'], to: 'returned', permission: 'bookings:return' },
  extend: { from: ['reserved', 'picked_up'], to: null, permission: 'bookings:extend' },
  edit_dates: { from: ['reserved'], to: null, permission: 'bookings:edit_dates' },
  cancel: { from: ['reserved'], to: 'cancelled', permission: 'bookings:cancel' },
  complete: { from: ['returned'], to: 'completed', permission: 'bookings:complete' },
};

const REFUSAL: Record<TransitionAction, (from: BookingStatus) => string> = {
  pickup: (s) => (s === 'picked_up' ? 'This booking was already picked up.' : 'Only reserved bookings can be picked up.'),
  return: (s) => (s === 'reserved' ? 'Nothing is out yet: mark it picked up first.' : 'This booking has already been returned.'),
  extend: () => 'Only reserved or picked-up bookings can be extended.',
  edit_dates: () => 'Only reserved bookings can have their dates changed.',
  cancel: (s) => (s === 'picked_up' ? 'The items are out with the customer. Process the return instead.' : 'Only reserved bookings can be cancelled.'),
  complete: (s) => (s === 'completed' ? 'This booking is already completed.' : 'Only bookings in cleaning can be marked cleaned.'),
};

export function assertTransition(status: BookingStatus, action: TransitionAction) {
  if (!TRANSITIONS[action].from.includes(status)) throw new ApiFailure('INVALID_TRANSITION', REFUSAL[action](status), { from: status, action });
}

const validation = (path: string, message: string) => new ApiFailure('VALIDATION_FAILED', message, { issues: [{ code: 'custom', path: [path], message }] });

/** A capability the input asks for (permissions.md §1 "cap"); a refusal is audited like a route 403. */
async function needCap(ctx: Ctx, permission: Permission, failure?: ApiFailure) {
  if (holds(ctx.actor, permission)) return;
  await ctx.audit({ action: 'access.denied', outcome: 'denied', entity: 'permission', entityId: permission, meta: { method: ctx.req.method, route: new URL(ctx.req.url).pathname } });
  throw failure ?? failures.forbidden([permission]);
}

const isoLines = (b: BookingDocument) => b.lines.map((l) => ({ l, startDate: dateToDay(l.startDate), endDate: dateToDay(l.endDate), blockedUntil: dateToDay(l.blockedUntil) }));
const firstStart = (b: BookingDocument) => isoLines(b).reduce((m, x) => (x.startDate < m ? x.startDate : m), dateToDay(b.lines[0]!.startDate));
/** Latest end among lines still out (all lines before pickup). */
function openEnd(b: BookingDocument): IsoDay {
  const open = isoLines(b).filter((x) => !x.l.returnedAt);
  const lines = open.length ? open : isoLines(b);
  return lines.reduce((m, x) => (x.endDate > m ? x.endDate : m), lines[0]!.endDate);
}

/** The booking's money as the ledger stands inside this transaction. */
async function moneyOf(b: BookingDocument, session?: ClientSession) {
  const ledger = await loadOrderLedger([b.orderId], { session });
  const row = ledger.bookings.find((x) => String(x._id) === String(b._id));
  if (!row) throw failures.notFound('That booking');
  return moneyBook(ledger).booking(row);
}

/** Condition photos: keys this user just completed as booking photos (single-use upload rows, 1 h). */
const PHOTO_KEY = /^booking-photos\/[a-f0-9]{32}\.webp$/;
async function verifyPhotos(keys: string[], actorId: string, session: ClientSession): Promise<string[]> {
  const unique = [...new Set(keys)];
  if (!unique.length) return [];
  const bad = () => new ApiFailure('UPLOAD_INVALID', 'A photo has expired or wasn’t uploaded here. Add it again.', { reason: 'unknown' });
  if (!unique.every((k) => PHOTO_KEY.test(k))) throw bad();
  const found = await Upload.countDocuments({ kind: 'booking_photo', status: 'used', userId: actorId, finalKey: { $in: unique } }).session(session);
  if (found !== unique.length) throw bad();
  return unique;
}

/**
 * Takes the order lock, then loads the booking for writing. `replayed` means this Idempotency-Key
 * already ran to commit (a crash before the answer was stored): the caller answers with the
 * booking as it now stands instead of acting twice.
 */
async function begin(id: string, action: TransitionAction | 'notes', ctx: Ctx, session: ClientSession) {
  const head = await Booking.findById(id, { orderId: 1 }).session(session).lean<{ orderId: unknown }>();
  if (!head) throw failures.notFound('That booking');
  const order = await lockOrder(String(head.orderId), opKeyOf(ctx.actor.id, ctx.idempotencyKey), session);
  const b = (await Booking.findById(id).session(session)) as BookingDocument | null;
  if (!b) throw failures.notFound('That booking');
  if (!order.replayed && action !== 'notes') assertTransition(b.status as BookingStatus, action);
  return { b, replayed: order.replayed };
}

async function context() {
  const settings = await getStoreSettings({ fresh: true });
  return { settings, today: toStoreDay(new Date(), settings.timezone) };
}

/**
 * TX+L: bumps availabilityRev on each product (sorted), then re-runs checkCart() for `lines` on
 * the blocking bookings read through the session, leaving this booking out. Each line keeps the
 * buffer it was booked with (E7).
 */
async function lockAndCheck(b: BookingDocument, lines: { productId: string; qty: number; startDate: IsoDay; endDate: IsoDay; bufferDays: number }[], today: IsoDay, session: ClientSession | undefined) {
  const ids = [...new Set(lines.map((l) => l.productId))].sort();
  if (session) for (const id of ids) await Product.updateOne({ _id: id }, { $inc: { availabilityRev: 1 } }, { session });
  const rows = await Product.find({ _id: { $in: ids } }, { status: 1, rentable: 1, sellable: 1, usableQty: 1 }).session(session ?? null).lean<{ _id: unknown; status: string; rentable: boolean; sellable: boolean; usableQty: number }[]>();
  const from = lines.reduce((m, l) => (l.startDate < m ? l.startDate : m), today);
  const { windows } = await loadBlockingBookings(ids, from, today, { session });
  // The buffer each line snapshotted (one per product: lines of one booking were priced together).
  const products = new Map<string, CartCheckProduct>();
  for (const p of rows) {
    const bufferDays = lines.find((l) => l.productId === String(p._id))?.bufferDays ?? 0;
    products.set(String(p._id), { id: String(p._id), status: p.status, rentable: p.rentable, sellable: p.sellable, usableQty: p.usableQty, bufferDays });
  }
  const check = (ls: typeof lines) =>
    checkCart(
      ls.map((l): CartCheckLine => ({ type: 'rental', productId: l.productId, qty: l.qty, startDate: l.startDate, endDate: l.endDate })),
      products,
      windows,
      today,
      { excludeBookingId: String(b._id) }
    );
  return { check, windows };
}

/* ---------- T4 pickup ---------- */

type PickupData = z.output<typeof pickupSchema>;

export async function pickupBooking(id: string, data: PickupData, ctx: Ctx): Promise<BookingDetailResponse> {
  const { settings, today } = await context();
  const receipt = await withTransaction(async (session) => {
    const { b, replayed } = await begin(id, 'pickup', ctx, session);
    if (replayed) return undefined;
    const start = firstStart(b);
    const earliest = addDays(start, -(settings.rental.earlyPickupDays ?? 0));
    if (today < earliest) throw new ApiFailure('PICKUP_TOO_EARLY', 'It’s too early to pick this up.', { earliest });
    for (const p of data.payments) checkMethod(p.method, settings);

    const money = await moneyOf(b, session);
    const paying = (kind: string) => data.payments.filter((p) => p.kind === kind).reduce((n, p) => n + p.amount, 0);
    const depositOwed = Math.max(0, money.depositDue - money.depositHeld);
    if (paying('rental') > money.balanceDue) throw new ApiFailure('PAYMENT_EXCEEDS_BALANCE', 'That’s more than the balance due.', { balanceDue: money.balanceDue });
    if (paying('deposit') > depositOwed) throw new ApiFailure('PAYMENT_EXCEEDS_BALANCE', 'That’s more than the deposit due.', { balanceDue: depositOwed });
    const balanceLeft = money.balanceDue - paying('rental');
    const depositLeft = depositOwed - paying('deposit');
    const short = (settings.rental.requireFullPaymentAtPickup && balanceLeft > 0) || depositLeft > 0;
    if (short) {
      if (!data.overrideBalance) throw new ApiFailure('PICKUP_BALANCE_DUE', 'Collect the balance and deposit before handing over.', { balanceDue: balanceLeft, depositDue: depositLeft });
      await needCap(ctx, 'bookings:override_balance', new ApiFailure('FORBIDDEN', 'Only an admin can hand over with money still due.', { required: ['bookings:override_balance'] }));
    }
    const photoKeys = await verifyPhotos(data.photos, ctx.actor.id, session);

    // Early pickup: the items leave before the start day, so the window starts today (re-checked under the lock).
    if (today < start) {
      const lines = isoLines(b).map((x) => ({ productId: String(x.l.productId), qty: x.l.qty, startDate: today, endDate: x.endDate, bufferDays: x.l.bufferDays }));
      const { check } = await lockAndCheck(b, lines, today, session);
      const result = check(lines);
      if (!result.ok) throw new ApiFailure('BOOKING_CONFLICT', 'These items aren’t free from today. Pick up on the booked day instead.', { lines: result.lines.filter((l) => l.status === 'unavailable' || l.status === 'product_unavailable') });
      b.pickedUpOn = dayToDate(today);
    }

    const posted = await postPayments({ orderId: b.orderId, bookingId: b._id, bookingNumber: b.bookingNumber }, data.payments.map((p) => ({ kind: p.kind, direction: 'in', amount: p.amount, method: p.method, reference: p.reference })), { actorId: ctx.actor.id, settings, today, session, audit: ctx.audit });
    b.status = 'picked_up';
    b.pickup = { at: new Date(), by: new Types.ObjectId(ctx.actor.id), idChecked: data.checklist.idChecked, idNote: data.checklist.idNote, photoKeys, note: data.note, overrideReason: short ? data.overrideReason : undefined } as BookingDoc['pickup'];
    await b.save({ session });
    await refreshOrderStatus(b.orderId, session);
    await ctx.audit({ action: 'booking.pickup', entity: 'booking', entityId: id, before: { status: 'reserved' }, after: { status: 'picked_up', balanceLeft, depositLeft, early: today < start, photos: photoKeys.length }, reason: short ? data.overrideReason : data.note }, { session });
    // Money taken at pickup: one "payment received" on WhatsApp for the receipt (docs/whatsapp).
    if (posted.ids[0]) await enqueue([{ type: 'payment_received', dedupeKey: dedupeKeys.payment(posted.ids[0]), paymentId: posted.ids[0], bookingId: b._id, orderId: b.orderId, customerId: b.customerId }], { session });
    return posted.receiptId;
  });
  return bookingDetail(id, receipt ? { receiptId: receipt } : {});
}

/* ---------- T6 / T6a return ---------- */

type ReturnData = z.output<typeof returnSchema>;

/** Splits an amount over what a return settles, in order: unpaid rent, late fees, damage (D-196). */
function settleOrder(amount: number, q: Pick<ReturnQuote, 'rentDue' | 'lateFees' | 'damageCharges'>) {
  const rent = Math.min(amount, q.rentDue);
  const late = Math.min(amount - rent, q.lateFees);
  return [rent, late, Math.min(amount - rent - late, q.damageCharges)] as const;
}

async function returnQuote(b: BookingDocument, data: ReturnData, ctx: Ctx, settings: StoredSettings, today: IsoDay, session?: ClientSession): Promise<ReturnQuote> {
  if (data.returnDate > today) throw validation('returnDate', 'A return can’t be in the future.');
  const pickedOn = b.pickup?.at ? toStoreDay(b.pickup.at, settings.timezone) : firstStart(b);
  if (data.returnDate < pickedOn) throw validation('returnDate', 'The return can’t be before the pickup.');
  if (data.returnDate < today) {
    await needCap(ctx, 'bookings:backdate', new ApiFailure('BACKDATE_NOT_ALLOWED', 'Only an admin can record a return on an earlier day.'));
    if ((data.backdateReason ?? '').length < 3) throw validation('backdateReason', 'Say why the return is recorded on an earlier day.');
  }
  if (data.lateFeeOverride) await needCap(ctx, 'bookings:override_late_fee', new ApiFailure('FORBIDDEN', 'Only an admin can change or waive a late fee.', { required: ['bookings:override_late_fee'] }));
  for (const l of data.lines) {
    const line = b.lines[l.lineIndex];
    if (!line) throw validation('lines', 'That item isn’t on this booking.');
    if (line.returnedAt) throw validation('lines', `${line.nameSnapshot} is already back.`);
  }

  const computed = data.lines.map((l) => {
    const line = b.lines[l.lineIndex]!;
    return lateFeeFor({ unitPrice: line.unitPrice, qty: line.qty, endDate: dateToDay(line.endDate) }, data.returnDate, settings.rental.lateFee);
  });
  // An admin override replaces the total, spread over the late lines like the computed fees (D-147).
  const fees = data.lateFeeOverride ? allocate(data.lateFeeOverride.amount, computed.map((c) => c.fee || (computed.every((x) => !x.fee) ? 1 : 0))) : computed.map((c) => c.fee);
  const lines = data.lines.map((l, i) => ({ lineIndex: l.lineIndex, lateDays: computed[i]!.lateDays, billableDays: computed[i]!.billableDays, lateFee: fees[i]!, damageCharge: l.damageCharge }));
  const lateFees = lines.reduce((n, l) => n + l.lateFee, 0);
  const damageCharges = lines.reduce((n, l) => n + l.damageCharge, 0);
  const money = await moneyOf(b, session);
  const finalReturn = data.lines.length === b.lines.filter((l) => !l.returnedAt).length;
  const returnedDeposit = data.lines.reduce((n, l) => n + b.lines[l.lineIndex]!.depositAmount, 0);
  // D-196: what's still unpaid on the booking is settled with the fees, before the deposit goes back.
  const rentDue = money.balanceDue;
  const s = suggestDepositRefund({ held: money.depositHeld, returnedDeposit, finalReturn, charges: rentDue + lateFees + damageCharges });
  return { returnDate: data.returnDate, lines, rentDue, lateFees, damageCharges, depositHeld: money.depositHeld, refundable: s.refundable, suggestedRefund: s.suggested, owed: s.owed, finalReturn };
}

/** POST /api/bookings/[id]/return with dryRun: the quote, nothing written. */
export async function quoteReturn(id: string, data: ReturnData, ctx: Ctx): Promise<{ quote: ReturnQuote }> {
  const { settings, today } = await context();
  const b = (await Booking.findById(id)) as BookingDocument | null;
  if (!b) throw failures.notFound('That booking');
  assertTransition(b.status as BookingStatus, 'return');
  return { quote: await returnQuote(b, data, ctx, settings, today) };
}

export async function returnBooking(id: string, data: ReturnData, ctx: Ctx): Promise<ReturnResult> {
  const { settings, today } = await context();
  const done = await withTransaction(async (session) => {
    const { b, replayed } = await begin(id, 'return', ctx, session);
    if (replayed) return undefined;
    const quote = await returnQuote(b, data, ctx, settings, today, session);
    const refund = data.depositRefund?.amount ?? 0;
    if (refund > quote.refundable) throw new ApiFailure('DEPOSIT_REFUND_EXCEEDS_HELD', 'That’s more than the deposit held for these items.', { held: quote.refundable });
    if (refund !== quote.suggestedRefund && (data.adjustReason ?? '').length < 3) throw validation('adjustReason', 'Say why the refund differs from the suggestion.');
    if (data.depositRefund && refund > 0) checkMethod(data.depositRefund.method, settings);
    for (const p of data.payments) checkMethod(p.method, settings);
    const settle = settleReturn({ refundable: quote.refundable, charges: quote.rentDue + quote.lateFees + quote.damageCharges, refund });
    const paying = data.payments.reduce((n, p) => n + p.amount, 0);
    if (paying > settle.owed) throw new ApiFailure('PAYMENT_EXCEEDS_BALANCE', 'That’s more than what’s owed.', { balanceDue: settle.owed });
    const photoKeys = await Promise.all(data.lines.map((l) => verifyPhotos(l.photos, ctx.actor.id, session)));

    const now = new Date();
    const returnDay = dayToDate(data.returnDate);
    const refunds = allocate(refund, data.lines.map((l) => b.lines[l.lineIndex]!.depositAmount || 1));
    for (const [i, l] of data.lines.entries()) {
      const line = b.lines[l.lineIndex]!;
      const q = quote.lines[i]!;
      // T6: the model derives the window from returnedOn: + buffer (early shrinks, late grows), lost needs no cleaning.
      line.returnedAt = now;
      line.returnedOn = returnDay;
      line.condition = l.condition;
      await ReturnRecord.create(
        [
          {
            bookingId: b._id,
            lineIndex: l.lineIndex,
            returnDate: returnDay,
            returnedAt: now,
            condition: l.condition,
            damageNotes: l.damageNotes,
            photoKeys: photoKeys[i],
            lateDays: q.lateDays,
            lateFee: q.lateFee,
            ...(data.lateFeeOverride ? { lateFeeOverride: { amount: q.lateFee, reason: data.lateFeeOverride.reason, by: ctx.actor.id } } : {}),
            damageCharge: q.damageCharge,
            depositRefunded: refunds[i]!,
            processedBy: ctx.actor.id,
          },
        ],
        { session }
      );
      // E5, E6: a damaged, unrepaired or lost unit can't be booked until someone puts it back in service.
      if (l.condition !== 'good') {
        const p = await Product.findById(line.productId, { usableQty: 1, status: 1 }).session(session).lean<{ usableQty: number; status: string }>();
        if (p) {
          const usableQty = Math.max(0, p.usableQty - line.qty);
          const status = usableQty === 0 && p.status === 'active' ? 'out_of_service' : p.status;
          await Product.updateOne({ _id: line.productId }, { $set: { usableQty, status }, $inc: { version: 1, availabilityRev: 1 } }, { session });
          await ctx.audit({ action: l.condition === 'lost' ? 'product.lost' : 'product.out_of_service', entity: 'product', entityId: String(line.productId), before: { usableQty: p.usableQty, status: p.status }, after: { usableQty, status }, reason: l.damageNotes }, { session });
        }
      }
    }

    const at = { orderId: b.orderId, bookingId: b._id, bookingNumber: b.bookingNumber };
    const post = (lines: PaymentLine[]) => postPayments(at, lines, { actorId: ctx.actor.id, settings, today, session, audit: ctx.audit, at: now });
    if (refund > 0) await post([{ kind: 'deposit_refund', direction: 'out', amount: refund, method: data.depositRefund!.method, note: data.adjustReason }]);
    if (settle.offset > 0) {
      // D-151, D-196: the deposit pays what's owed, unpaid rent first, then late fees, then damage. No cash moves.
      const [rent, late, damage] = settleOrder(settle.offset, quote);
      await post([
        { kind: 'deposit_refund', direction: 'out', amount: settle.offset, method: DEPOSIT_OFFSET_METHOD, note: rent > 0 ? 'Kept from the deposit for unpaid rent and charges' : 'Kept from the deposit for fees and charges' },
        { kind: 'rental', direction: 'in', amount: rent, method: DEPOSIT_OFFSET_METHOD },
        { kind: 'late_fee', direction: 'in', amount: late, method: DEPOSIT_OFFSET_METHOD },
        { kind: 'damage_charge', direction: 'in', amount: damage, method: DEPOSIT_OFFSET_METHOD },
      ]);
    }
    const taken = await post(data.payments.map((p) => ({ kind: p.kind, direction: 'in', amount: p.amount, method: p.method, reference: p.reference })));

    const before = b.status;
    if (b.lines.every((l) => l.returnedAt)) b.status = 'returned';
    await b.save({ session });
    await refreshOrderStatus(b.orderId, session);
    if (data.lateFeeOverride) {
      await ctx.audit({ action: 'fee.waive', entity: 'booking', entityId: id, before: { lateFees: quote.lines.reduce((n, l) => n + l.lateFee, 0) }, after: { lateFees: data.lateFeeOverride.amount }, reason: data.lateFeeOverride.reason }, { session });
    }
    const reason = [data.backdateReason && `Recorded for ${data.returnDate}: ${data.backdateReason}`, refund !== quote.suggestedRefund && data.adjustReason && `Refund adjusted: ${data.adjustReason}`, data.note].filter(Boolean).join(' · ');
    await ctx.audit(
      { action: 'booking.return', entity: 'booking', entityId: id, before: { status: before }, after: { status: b.status, returnDate: data.returnDate, lines: data.lines.map((l) => ({ lineIndex: l.lineIndex, condition: l.condition })), lateFees: quote.lateFees, damageCharges: quote.damageCharges, depositRefund: refund }, reason: reason || undefined },
      { session }
    );
    // Everything back: "return completed" with the final bill on WhatsApp (docs/whatsapp).
    if (b.status === 'returned') await enqueue([{ type: 'return_completed', dedupeKey: dedupeKeys.returned(b._id), bookingId: b._id, orderId: b.orderId, customerId: b.customerId, document: 'invoice' }], { session });
    return { quote, receiptId: taken.receiptId };
  });
  const detail = await bookingDetail(id, done?.receiptId ? { receiptId: done.receiptId } : {});
  const quote = done?.quote ?? (await returnQuoteAfter(detail, data));
  // E3: later bookings the return now collides with; saved anyway, reported here.
  return { ...detail, quote, nextBookingConflicts: detail.collisions };
}

/** A replayed return (crash re-run) has no quote of its own: rebuild it from the stored records. */
async function returnQuoteAfter(detail: BookingDetailResponse, data: ReturnData): Promise<ReturnQuote> {
  const records = detail.returns.filter((r) => data.lines.some((l) => l.lineIndex === r.lineIndex));
  const lateFees = records.reduce((n, r) => n + r.lateFee, 0);
  const damageCharges = records.reduce((n, r) => n + r.damageCharge, 0);
  return { returnDate: data.returnDate, lines: records.map((r) => ({ lineIndex: r.lineIndex, lateDays: r.lateDays, billableDays: r.lateDays, lateFee: r.lateFee, damageCharge: r.damageCharge })), rentDue: 0, lateFees, damageCharges, depositHeld: detail.booking.depositHeld, refundable: 0, suggestedRefund: 0, owed: 0, finalReturn: detail.booking.status === 'returned' };
}

/* ---------- T3 extend ---------- */

type ExtendData = z.output<typeof extendSchema>;

async function extendPlan(b: BookingDocument, data: ExtendData, today: IsoDay, session?: ClientSession): Promise<{ quote: ExtendQuote; currentEnd: IsoDay }> {
  assertTransition(b.status as BookingStatus, 'extend');
  const currentEnd = openEnd(b);
  if (data.newEndDate <= currentEnd) throw validation('newEndDate', 'Choose a day after the current return day.');
  const open = isoLines(b)
    .map((x, lineIndex) => ({ ...x, lineIndex }))
    .filter((x) => !x.l.returnedAt);
  const linesTo = (end: IsoDay) => open.map((x) => ({ productId: String(x.l.productId), qty: x.l.qty, startDate: x.startDate, endDate: end > x.endDate ? end : x.endDate, bufferDays: x.l.bufferDays }));
  const { check } = await lockAndCheck(b, linesTo(data.newEndDate), today, session);
  const result = check(linesTo(data.newEndDate));
  if (!result.ok) {
    // E2: the latest end every line can still reach (P-10 offers it).
    let latestEnd = currentEnd;
    for (let day = addDays(currentEnd, 1); day < data.newEndDate; day = addDays(day, 1)) {
      if (!check(linesTo(day)).ok) break;
      latestEnd = day;
    }
    const lines = result.lines
      .filter((r) => r.status === 'unavailable' || r.status === 'product_unavailable')
      .map((r) => {
        const x = open[r.lineIndex]!;
        return { lineIndex: x.lineIndex, productId: String(x.l.productId), productName: x.l.nameSnapshot, requestedQty: r.requestedQty, availableQty: r.availableQty, reason: r.reason, conflicts: r.conflicts };
      });
    throw new ApiFailure('BOOKING_CONFLICT', latestEnd === currentEnd ? 'This booking can’t be extended: the next booking needs these items.' : 'The items aren’t free for all of those days.', { lines, latestEnd, currentEnd, requestedEnd: data.newEndDate });
  }
  const perLine = open.map((x) => {
    const extra = data.newEndDate > x.endDate ? diffDays(x.endDate, data.newEndDate) : 0;
    return { lineIndex: x.lineIndex, fee: extensionFeeFor(x.l, extra), blockedUntil: addDays(data.newEndDate > x.endDate ? data.newEndDate : x.endDate, x.l.bufferDays) };
  });
  return { quote: { newEndDate: data.newEndDate, extraDays: diffDays(currentEnd, data.newEndDate), fee: perLine.reduce((n, p) => n + p.fee, 0), perLine }, currentEnd };
}

/** dryRun: the fee or the conflict, advisory (no lock, nothing written). */
export async function quoteExtend(id: string, data: ExtendData): Promise<{ quote: ExtendQuote }> {
  const { today } = await context();
  const b = (await Booking.findById(id)) as BookingDocument | null;
  if (!b) throw failures.notFound('That booking');
  return { quote: (await extendPlan(b, data, today)).quote };
}

export async function extendBooking(id: string, data: ExtendData, ctx: Ctx): Promise<BookingDetailResponse & { quote: ExtendQuote }> {
  const { settings, today } = await context();
  const done = await withTransaction(async (session) => {
    const { b, replayed } = await begin(id, 'extend', ctx, session);
    if (replayed) return undefined;
    const { quote, currentEnd } = await extendPlan(b, data, today, session);
    for (const p of data.payments) {
      checkMethod(p.method, settings);
      if (p.kind !== 'extension_fee') throw validation('payments', 'An extension takes extension fee payments only.');
    }
    const due = quote.fee + (await moneyOf(b, session)).balanceDue;
    if (data.payments.reduce((n, p) => n + p.amount, 0) > due) throw new ApiFailure('PAYMENT_EXCEEDS_BALANCE', 'That’s more than what’s due.', { balanceDue: due });
    const before = isoLines(b).map((x) => ({ endDate: x.endDate, blockedUntil: x.blockedUntil }));
    const newEnd = dayToDate(data.newEndDate);
    for (const l of b.lines) if (!l.returnedAt && l.endDate < newEnd) l.endDate = newEnd;
    b.extensions.push({ fromEnd: dayToDate(currentEnd), toEnd: newEnd, by: new Types.ObjectId(ctx.actor.id), at: new Date(), fee: quote.fee });
    await b.save({ session });
    const posted = await postPayments({ orderId: b.orderId, bookingId: b._id, bookingNumber: b.bookingNumber }, data.payments.map((p) => ({ kind: 'extension_fee', direction: 'in', amount: p.amount, method: p.method, reference: p.reference })), { actorId: ctx.actor.id, settings, today, session, audit: ctx.audit });
    await refreshOrderStatus(b.orderId, session);
    await ctx.audit({ action: 'booking.extend', entity: 'booking', entityId: id, before: { endDate: currentEnd, lines: before }, after: { endDate: data.newEndDate, fee: quote.fee }, reason: data.note }, { session });
    return { quote, receiptId: posted.receiptId };
  });
  const detail = await bookingDetail(id, done?.receiptId ? { receiptId: done.receiptId } : {});
  return { ...detail, quote: done?.quote ?? { newEndDate: data.newEndDate, extraDays: 0, fee: 0, perLine: [] } };
}

/* ---------- T2 date edit (no UI) ---------- */

type DatesData = z.output<typeof bookingDatesSchema>;

export async function editBookingDates(id: string, data: DatesData, ctx: Ctx): Promise<BookingDetailResponse> {
  const { today } = await context();
  await withTransaction(async (session) => {
    const { b, replayed } = await begin(id, 'edit_dates', ctx, session);
    if (replayed) return;
    const lines = isoLines(b).map((x) => ({ productId: String(x.l.productId), qty: x.l.qty, startDate: x.startDate, endDate: x.endDate, bufferDays: x.l.bufferDays }));
    const before = lines.map((l) => ({ startDate: l.startDate, endDate: l.endDate }));
    for (const change of data.lines) {
      const line = lines[change.lineIndex];
      if (!line) throw validation('lines', 'That item isn’t on this booking.');
      // Staff move dates forward only; an earlier start or end needs the capability.
      if (change.startDate < line.startDate || change.endDate < line.endDate) await needCap(ctx, 'bookings:edit_dates_backward');
      if (change.startDate < today) await needCap(ctx, 'bookings:backdate', new ApiFailure('BACKDATE_NOT_ALLOWED', 'Rentals can’t start before today.'));
      line.startDate = change.startDate;
      line.endDate = change.endDate;
    }
    const { check } = await lockAndCheck(b, lines, today, session);
    const result = check(lines);
    if (!result.ok) throw new ApiFailure('BOOKING_CONFLICT', 'The items aren’t free for those dates.', { lines: result.lines.filter((l) => l.status === 'unavailable' || l.status === 'product_unavailable') });
    for (const change of data.lines) {
      const l = b.lines[change.lineIndex]!;
      const days = diffDays(change.startDate, change.endDate) + 1;
      // OQ-19: re-priced at the snapshot rate; a per-rental price doesn't change with the days.
      if (l.priceUnit === 'per_day' && days !== l.rentalDays) l.lineTotal = Math.round((l.lineTotal * days) / Math.max(1, l.rentalDays));
      l.rentalDays = days;
      l.startDate = dayToDate(change.startDate);
      l.endDate = dayToDate(change.endDate);
    }
    await b.save({ session });
    await refreshOrderStatus(b.orderId, session);
    await ctx.audit({ action: 'booking.date_edit', entity: 'booking', entityId: id, before: { lines: before }, after: { lines: lines.map((l) => ({ startDate: l.startDate, endDate: l.endDate })) }, reason: data.reason }, { session });
  });
  return bookingDetail(id);
}

/* ---------- T5 cancel ---------- */

type CancelData = z.output<typeof cancelSchema>;

export async function cancelBooking(id: string, data: CancelData, ctx: Ctx): Promise<BookingDetailResponse> {
  const { settings, today } = await context();
  await withTransaction(async (session) => {
    const { b, replayed } = await begin(id, 'cancel', ctx, session);
    if (replayed) return;
    if (today > firstStart(b)) await needCap(ctx, 'bookings:cancel_after_start', new ApiFailure('FORBIDDEN', 'The rental has started. Ask an admin to cancel it.', { required: ['bookings:cancel_after_start'] }));
    // Money out with a cancellation is a refund (B5 prompt): orders:refund, and the route asks for a step-up.
    if (data.refunds.length) await needCap(ctx, 'orders:refund');
    const money = await moneyOf(b, session);
    const total = (kind: string) => data.refunds.filter((r) => r.kind === kind).reduce((n, r) => n + r.amount, 0);
    if (total('refund') > money.paid) throw new ApiFailure('REFUND_EXCEEDS_PAID', 'That’s more than the customer paid.', { refundable: Math.max(0, money.paid) });
    if (total('deposit_refund') > money.depositHeld) throw new ApiFailure('DEPOSIT_REFUND_EXCEEDS_HELD', 'That’s more than the deposit held.', { held: money.depositHeld });
    for (const r of data.refunds) checkMethod(r.method, settings);
    await postPayments({ orderId: b.orderId, bookingId: b._id }, data.refunds.map((r) => ({ kind: r.kind, direction: 'out', amount: r.amount, method: r.method, note: 'Booking cancelled' })), { actorId: ctx.actor.id, settings, today, session, audit: ctx.audit });
    b.status = 'cancelled';
    b.cancellation = { at: new Date(), by: new Types.ObjectId(ctx.actor.id), reason: data.reason, note: data.note } as BookingDoc['cancellation'];
    await b.save({ session });
    await refreshOrderStatus(b.orderId, session);
    await ctx.audit({ action: 'booking.cancel', entity: 'booking', entityId: id, before: { status: 'reserved' }, after: { status: 'cancelled', refunded: total('refund'), depositRefunded: total('deposit_refund') }, reason: data.note ? `${data.reason}: ${data.note}` : data.reason }, { session });
    await enqueue([{ type: 'booking_cancelled', dedupeKey: dedupeKeys.cancelled(b._id), bookingId: b._id, orderId: b.orderId, customerId: b.customerId }], { session });
  });
  return bookingDetail(id);
}

/* ---------- T7 complete, T7a automatic ---------- */

const lastBlocked = (b: BookingDocument) => isoLines(b).reduce((m, x) => (x.blockedUntil > m ? x.blockedUntil : m), dateToDay(b.lines[0]!.blockedUntil));

export async function completeBooking(id: string, data: CompleteInput, ctx: Ctx): Promise<BookingDetailResponse> {
  const { today } = await context();
  await withTransaction(async (session) => {
    const { b } = await begin(id, 'complete', ctx, session);
    const until = lastBlocked(b);
    const early = until > today;
    // T7: marking ready early frees cleaning days, so it needs a reason and is audited (D-149).
    if (early && (data.note ?? '').trim().length < 3) throw validation('note', 'Say why the cleaning finished early.');
    b.status = 'completed';
    b.completedAt = new Date();
    if (early) b.completedOn = dayToDate(today);
    await b.save({ session });
    await ctx.audit({ action: 'booking.complete', entity: 'booking', entityId: id, before: { status: 'returned', blockedUntil: until }, after: { status: 'completed', blockedUntil: lastBlocked(b) }, reason: data.note, meta: { early } }, { session });
  });
  return bookingDetail(id);
}

/** PATCH /api/bookings/[id]: staff notes (D-148), any status. */
export async function updateBookingNotes(id: string, notes: string, ctx: Ctx): Promise<BookingDetailResponse> {
  await withTransaction(async (session) => {
    const { b } = await begin(id, 'notes', ctx, session);
    const before = b.notes ?? '';
    b.notes = notes || undefined;
    await b.save({ session });
    await ctx.audit({ action: 'booking.notes', entity: 'booking', entityId: id, before: { notes: before }, after: { notes } }, { session });
  });
  return bookingDetail(id);
}

const SYSTEM: Actor = { type: 'cron' };
let lastSweep = 0;

/**
 * T7a: a booking in cleaning completes by itself once its last cleaning day has passed. Run by
 * the daily cron (B7) and lazily before booking reads, at most once a minute per instance. Each
 * one is its own transaction, under its order lock, audited as the system.
 */
export async function completeFinishedCleaning(opts: { force?: boolean } = {}): Promise<number> {
  if (!opts.force && Date.now() - lastSweep < 60_000) return 0;
  lastSweep = Date.now();
  const { today } = await context();
  const due = await Booking.find({ status: 'returned', lines: { $not: { $elemMatch: { blockedUntil: { $gte: dayToDate(today) } } } } }, { _id: 1 }).limit(200).lean<{ _id: unknown }[]>();
  let n = 0;
  for (const { _id } of due) {
    const done = await withTransaction(async (session) => {
      const b = (await Booking.findOne({ _id, status: 'returned' }).session(session)) as BookingDocument | null;
      if (!b || lastBlocked(b) >= today) return false;
      await lockOrder(b.orderId, undefined, session);
      b.status = 'completed';
      b.completedAt = new Date();
      await b.save({ session });
      await writeAudit(SYSTEM, { action: 'booking.complete', entity: 'booking', entityId: String(_id), before: { status: 'returned' }, after: { status: 'completed' }, reason: 'Cleaning days ended' }, { session });
      return true;
    });
    if (done) n += 1;
  }
  return n;
}
