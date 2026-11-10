import { DEPOSIT_OFFSET_METHOD } from '@/lib/booking-constants';
import { BLOCKING_STATUSES, type BookingStatus } from '@/lib/booking-status';
import { addDays, diffDays, toStoreDay, type IsoDay } from '@/lib/day';
import { allocate } from '@/lib/pricing';
import { extensionFeeFor, lateFeeFor, settleReturn, suggestDepositRefund } from '@/lib/rental-fees';
import { bookingNotesSchema, cancelSchema, completeSchema, extendSchema, pickupSchema, returnSchema } from '@/validators/booking';
import { ApiError } from '../errors';
import type { BookingsService } from '../bookings';
import type { BookingCounts, CalendarWindow, ExtendQuote, ReturnQuote } from '../types';
import { checkCart, effectiveWindow, type CartCheckLine, type CartCheckProduct } from './availability';
import { audit, autoComplete, bookingMoney, bookingResponse, checkProducts, collisionsFor, currentActor, issueReceipt, matches, mockDb, nextId, notFound, openEnd, parseInput, summarizeBooking } from './db';
import type { MockBooking, MockPayment } from './fixtures';
import { clone, isScenario, paginate, simulate } from './scenario';

/*
 * Booking actions after the sale (api-contract §3.7, booking-state-machine §3). Each handler
 * re-checks its own guards with the contract's error codes; screens only mirror them
 * (src/lib/booking-actions.ts). The mock is synchronous after its latency, so a check and
 * its write can't interleave (the real handlers use a transaction).
 */

/* Idempotency (api-contract §1): a replay with the same key returns the first answer. */
const replies = new Map<string, unknown>();
async function once<T>(key: string | undefined, run: () => T): Promise<T> {
  if (!key) throw new ApiError('VALIDATION_FAILED', 'This action needs an Idempotency-Key.', 400);
  if (replies.has(key)) return clone(replies.get(key) as T);
  const result = run();
  replies.set(key, clone(result));
  return result;
}

function load(id: string) {
  const d = mockDb();
  const b = d.bookings.find((x) => x.id === id);
  if (!b) throw notFound('booking');
  autoComplete(b, d.today);
  return b;
}

const invalid = (b: MockBooking, action: string, message: string) => new ApiError('INVALID_TRANSITION', message, 409, { from: b.status, action });

function checkMethod(method: string) {
  if (!mockDb().settings.paymentMethods.includes(method)) throw new ApiError('PAYMENT_METHOD_INVALID', `${method} isn’t a payment method this store takes.`, 400);
}

function record(b: MockBooking, actorId: string, p: Pick<MockPayment, 'kind' | 'direction' | 'amount' | 'method'> & { note?: string }) {
  const payment: MockPayment = { id: nextId(7), orderId: b.orderId, bookingId: b.id, takenById: actorId, at: new Date().toISOString(), ...p };
  mockDb().payments.push(payment);
  audit({ actorId, action: p.direction === 'in' ? 'payment' : p.kind === 'deposit_refund' ? 'deposit.refund' : 'refund', entity: 'payment', entityId: payment.id, after: { kind: p.kind, amount: p.amount, method: p.method }, reason: p.note });
  return payment;
}

/** Splits an amount over what a return settles, in order: unpaid rent, late fees, damage (D-196). */
function settleOrder(amount: number, q: Pick<ReturnQuote, 'rentDue' | 'lateFees' | 'damageCharges'>) {
  const rent = Math.min(amount, q.rentDue);
  const late = Math.min(amount - rent, q.lateFees);
  return [rent, late, Math.min(amount - rent - late, q.damageCharges)] as const;
}

const lastBlocked = (b: MockBooking) => b.lines.reduce((m, l) => (l.blockedUntil > m ? l.blockedUntil : m), b.lines[0]!.blockedUntil);

function filtered({ status, due, from, to, productId, customerId, q, period }: Parameters<BookingsService['list']>[0] = {}) {
  const d = mockDb();
  const { today } = d;
  for (const b of d.bookings) autoComplete(b, today);
  return d.bookings
    .filter((b) => (!productId || b.lines.some((l) => l.productId === productId)) && (!customerId || b.customerId === customerId))
    .map(summarizeBooking)
    .filter(
      (s) =>
        (!status || s.status === status) &&
        (!from || s.endDate >= from) &&
        (!to || s.startDate <= to) &&
        (due !== 'pickup_today' || (s.status === 'reserved' && s.startDate === today)) &&
        (due !== 'return_today' || (s.status === 'picked_up' && s.endDate === today)) &&
        (due !== 'overdue' || (s.status === 'picked_up' && s.overdueDays !== undefined)) &&
        matches(q, s.bookingNumber, s.customerName, s.customerPhone, ...d.receipts.filter((r) => r.bookingId === s.id).map((r) => r.number)) &&
        (!period || BLOCKING_STATUSES.includes(s.status) === (period === 'current'))
    );
}

/** Products as an extension sees them: each line keeps the buffer it was booked with (E7). */
function extendProducts(b: MockBooking): Map<string, CartCheckProduct> {
  const map = checkProducts();
  for (const l of b.lines) {
    const p = map.get(l.productId);
    if (p) map.set(l.productId, { ...p, bufferDays: l.bufferDays });
  }
  return map;
}

export const mockBookings: BookingsService = {
  async list({ page, pageSize, ...query } = {}) {
    await simulate();
    await currentActor();
    const rows = filtered(query).sort((a, b) => (query.period === 'current' ? a.startDate.localeCompare(b.startDate) : b.createdAt.localeCompare(a.createdAt)));
    return paginate(rows, page, pageSize);
  },

  async counts(query = {}) {
    await simulate();
    await currentActor();
    const counts: BookingCounts = { all: 0, reserved: 0, picked_up: 0, returned: 0, completed: 0, cancelled: 0 };
    if (isScenario('empty')) return counts;
    for (const s of filtered(query)) {
      counts.all += 1;
      if (s.status in counts) counts[s.status as keyof BookingCounts] += 1;
    }
    return counts;
  },

  async get(id) {
    await simulate();
    await currentActor();
    return bookingResponse(load(id));
  },

  async update(id, input) {
    await simulate();
    const actor = await currentActor();
    const { notes } = parseInput(bookingNotesSchema, input);
    const b = load(id);
    const before = b.notes ?? '';
    b.notes = notes || undefined;
    audit({ actorId: actor.id, action: 'booking.notes', entity: 'booking', entityId: b.id, before: { notes: before }, after: { notes } });
    return bookingResponse(b);
  },

  async pickup(id, input, { idempotencyKey }) {
    await simulate();
    const actor = await currentActor();
    return once(idempotencyKey, () => {
      const data = parseInput(pickupSchema, input);
      const d = mockDb();
      const b = load(id);
      if (b.status !== 'reserved') throw invalid(b, 'pickup', b.status === 'picked_up' ? 'This booking was already picked up.' : 'Only reserved bookings can be picked up.');
      const start = b.lines.reduce((m, l) => (l.startDate < m ? l.startDate : m), b.lines[0]!.startDate);
      const earliest = addDays(start, -(d.settings.rental.earlyPickupDays ?? 0));
      if (d.today < earliest) throw new ApiError('PICKUP_TOO_EARLY', 'It’s too early to pick this up.', 409, { earliest });
      for (const p of data.payments) checkMethod(p.method);

      const money = bookingMoney(b);
      const paying = (kind: string) => data.payments.filter((p) => p.kind === kind).reduce((n, p) => n + p.amount, 0);
      const depositOwed = Math.max(0, money.depositDue - money.depositHeld);
      if (paying('rental') > money.balanceDue) throw new ApiError('PAYMENT_EXCEEDS_BALANCE', 'That’s more than the balance due.', 400, { balanceDue: money.balanceDue });
      if (paying('deposit') > depositOwed) throw new ApiError('PAYMENT_EXCEEDS_BALANCE', 'That’s more than the deposit due.', 400, { balanceDue: depositOwed });
      const balanceLeft = money.balanceDue - paying('rental');
      const depositLeft = depositOwed - paying('deposit');
      if ((d.settings.rental.requireFullPaymentAtPickup && balanceLeft > 0) || depositLeft > 0) {
        if (!data.overrideBalance) throw new ApiError('PICKUP_BALANCE_DUE', 'Collect the balance and deposit before handing over.', 409, { balanceDue: balanceLeft, depositDue: depositLeft });
        if (actor.role !== 'admin') throw new ApiError('FORBIDDEN', 'Only an admin can hand over with money still due.', 403, { required: ['admin'] });
      }

      const now = new Date().toISOString();
      const taken = data.payments.map((p) => record(b, actor.id, { kind: p.kind, direction: 'in', amount: p.amount, method: p.method }));
      const receipt = issueReceipt(b, taken, actor.id);
      b.status = 'picked_up';
      b.pickedUpAt = now;
      b.pickup = { at: now, byId: actor.id, idChecked: data.checklist.idChecked, idNote: data.checklist.idNote, photos: data.photos, note: data.note, overrideReason: data.overrideBalance ? data.overrideReason : undefined };
      audit({ actorId: actor.id, action: 'booking.pickup', entity: 'booking', entityId: b.id, before: { status: 'reserved' }, after: { status: 'picked_up', balanceLeft, depositLeft }, reason: data.overrideBalance ? data.overrideReason : data.note });
      return { ...bookingResponse(b), ...(receipt ? { receipt } : {}) };
    });
  },

  return: (async (id: string, input: Parameters<BookingsService['return']>[1], options?: { idempotencyKey?: string }) => {
    await simulate();
    const actor = await currentActor();
    const data = parseInput(returnSchema, input);
    const d = mockDb();
    const s = d.settings;

    const quoteFor = (b: MockBooking) => {
      if (b.status !== 'picked_up') throw invalid(b, 'return', b.status === 'reserved' ? 'Nothing is out yet: mark it picked up first.' : 'This booking has already been returned.');
      if (data.returnDate > d.today) throw new ApiError('VALIDATION_FAILED', 'A return can’t be in the future.', 400, { issues: [{ path: ['returnDate'], message: 'Choose today or an earlier day.' }] });
      const pickedOn = b.pickedUpAt ? toStoreDay(new Date(b.pickedUpAt), s.timezone) : b.lines[0]!.startDate;
      if (data.returnDate < pickedOn) throw new ApiError('VALIDATION_FAILED', 'The return can’t be before the pickup.', 400, { issues: [{ path: ['returnDate'], message: 'Choose a day on or after the pickup.' }] });
      if (data.returnDate < d.today) {
        if (actor.role !== 'admin') throw new ApiError('FORBIDDEN', 'Only an admin can record a return on an earlier day.', 403, { required: ['admin'] });
        if ((data.backdateReason ?? '').length < 3) throw new ApiError('VALIDATION_FAILED', 'Say why the return is recorded on an earlier day.', 400, { issues: [{ path: ['backdateReason'], message: 'Say why the return is recorded on an earlier day.' }] });
      }
      if (data.lateFeeOverride && actor.role !== 'admin') throw new ApiError('FORBIDDEN', 'Only an admin can change or waive a late fee.', 403, { required: ['admin'] });
      for (const l of data.lines) {
        const line = b.lines[l.lineIndex];
        if (!line) throw new ApiError('VALIDATION_FAILED', 'That item isn’t on this booking.', 400, { issues: [{ path: ['lines'], message: 'Unknown item.' }] });
        if (line.returnedAt) throw new ApiError('VALIDATION_FAILED', `${line.name} is already back.`, 400, { issues: [{ path: ['lines'], message: 'Already returned.' }] });
      }

      const computed = data.lines.map((l) => ({ ...lateFeeFor(b.lines[l.lineIndex]!, data.returnDate, s.rental.lateFee), lineIndex: l.lineIndex }));
      // An admin override replaces the total, spread over the late lines like the computed fees (D-147).
      const fees = data.lateFeeOverride ? allocate(data.lateFeeOverride.amount, computed.map((c) => c.fee || (computed.every((x) => !x.fee) ? 1 : 0))) : computed.map((c) => c.fee);
      const lines = data.lines.map((l, i) => ({ lineIndex: l.lineIndex, lateDays: computed[i]!.lateDays, billableDays: computed[i]!.billableDays, lateFee: fees[i]!, damageCharge: l.damageCharge }));
      const lateFees = lines.reduce((n, l) => n + l.lateFee, 0);
      const damageCharges = lines.reduce((n, l) => n + l.damageCharge, 0);
      const money = bookingMoney(b);
      const open = b.lines.filter((l) => !l.returnedAt).length;
      const finalReturn = data.lines.length === open;
      const returnedDeposit = data.lines.reduce((n, l) => n + b.lines[l.lineIndex]!.depositAmount, 0);
      // D-196: what's still unpaid on the booking is settled with the fees, before the deposit goes back.
      const rentDue = money.balanceDue;
      const sugg = suggestDepositRefund({ held: money.depositHeld, returnedDeposit, finalReturn, charges: rentDue + lateFees + damageCharges });
      const quote: ReturnQuote = { returnDate: data.returnDate, lines, rentDue, lateFees, damageCharges, depositHeld: money.depositHeld, refundable: sugg.refundable, suggestedRefund: sugg.suggested, owed: sugg.owed, finalReturn };
      return { quote, money };
    };

    if (data.dryRun) return { quote: quoteFor(load(id)).quote };

    return once(options?.idempotencyKey, () => {
      const b = load(id);
      const { quote } = quoteFor(b);
      const refund = data.depositRefund?.amount ?? 0;
      if (refund > quote.refundable) throw new ApiError('DEPOSIT_REFUND_EXCEEDS_HELD', 'That’s more than the deposit held for these items.', 400, { held: quote.refundable });
      if (refund !== quote.suggestedRefund && (data.adjustReason ?? '').length < 3) throw new ApiError('VALIDATION_FAILED', 'Say why the refund differs from the suggestion.', 400, { issues: [{ path: ['adjustReason'], message: 'Say why the refund differs from the suggestion.' }] });
      if (data.depositRefund && refund > 0) checkMethod(data.depositRefund.method);
      for (const p of data.payments) checkMethod(p.method);
      const settle = settleReturn({ refundable: quote.refundable, charges: quote.rentDue + quote.lateFees + quote.damageCharges, refund });
      const paying = data.payments.reduce((n, p) => n + p.amount, 0);
      if (paying > settle.owed) throw new ApiError('PAYMENT_EXCEEDS_BALANCE', 'That’s more than what’s owed.', 400, { balanceDue: settle.owed });

      const now = new Date().toISOString();
      const refunds = allocate(refund, data.lines.map((l) => b.lines[l.lineIndex]!.depositAmount || 1));
      data.lines.forEach((l, i) => {
        const line = b.lines[l.lineIndex]!;
        const q = quote.lines[i]!;
        line.returnedAt = now;
        line.condition = l.condition;
        line.outcome = l.condition === 'good' ? 'ok' : l.condition === 'lost' ? 'lost' : 'damaged';
        // T6: the window ends at the actual return plus cleaning (early shrinks, late extends). A lost item needs no cleaning.
        line.blockedUntil = l.condition === 'lost' ? data.returnDate : addDays(data.returnDate, line.bufferDays);
        if (line.blockedUntil < line.blockedFrom) line.blockedUntil = line.blockedFrom;
        d.returns.push({ bookingId: b.id, lineIndex: l.lineIndex, returnedAt: now, returnDate: data.returnDate, condition: l.condition, damageNotes: l.damageNotes, photos: l.photos, lateDays: q.lateDays, lateFee: q.lateFee, damageCharge: q.damageCharge, depositRefunded: refunds[i]!, processedById: actor.id });
        // E5, E6: a damaged or lost unit can't be booked until someone puts it back in service.
        if (l.condition !== 'good') {
          const p = d.products.find((x) => x.id === line.productId);
          if (p) {
            const before = { usableQty: p.usableQty, status: p.status };
            p.usableQty = Math.max(0, p.usableQty - line.qty);
            if (p.usableQty === 0 && p.status === 'active') p.status = 'out_of_service';
            p.version += 1;
            audit({ actorId: actor.id, action: l.condition === 'lost' ? 'product.lost' : 'product.out_of_service', entity: 'product', entityId: p.id, before, after: { usableQty: p.usableQty, status: p.status }, reason: l.damageNotes });
          }
        }
      });

      if (refund > 0) record(b, actor.id, { kind: 'deposit_refund', direction: 'out', amount: refund, method: data.depositRefund!.method, note: data.adjustReason });
      if (settle.offset > 0) {
        // D-151, D-196: the deposit pays what's owed, unpaid rent first, then late fees, then damage. No cash moves.
        const [rentShare, lateShare, damageShare] = settleOrder(settle.offset, quote);
        record(b, actor.id, { kind: 'deposit_refund', direction: 'out', amount: settle.offset, method: DEPOSIT_OFFSET_METHOD, note: rentShare > 0 ? 'Kept from the deposit for unpaid rent and charges' : 'Kept from the deposit for fees and charges' });
        if (rentShare > 0) record(b, actor.id, { kind: 'rental', direction: 'in', amount: rentShare, method: DEPOSIT_OFFSET_METHOD });
        if (lateShare > 0) record(b, actor.id, { kind: 'late_fee', direction: 'in', amount: lateShare, method: DEPOSIT_OFFSET_METHOD });
        if (damageShare > 0) record(b, actor.id, { kind: 'damage_charge', direction: 'in', amount: damageShare, method: DEPOSIT_OFFSET_METHOD });
      }
      const taken = data.payments.map((p) => record(b, actor.id, { kind: p.kind, direction: 'in', amount: p.amount, method: p.method }));
      const receipt = issueReceipt(b, taken, actor.id);

      const before = b.status;
      if (b.lines.every((l) => l.returnedAt)) {
        b.status = 'returned';
        b.returnedAt = now;
      }
      const reason = [data.backdateReason && `Recorded for ${data.returnDate}: ${data.backdateReason}`, data.lateFeeOverride && `Late fee set to ${data.lateFeeOverride.amount}: ${data.lateFeeOverride.reason}`, refund !== quote.suggestedRefund && data.adjustReason && `Refund adjusted: ${data.adjustReason}`, data.note]
        .filter(Boolean)
        .join(' · ');
      audit({ actorId: actor.id, action: 'booking.return', entity: 'booking', entityId: b.id, before: { status: before }, after: { status: b.status, lines: data.lines.map((l) => ({ lineIndex: l.lineIndex, condition: l.condition })), lateFees: quote.lateFees, damageCharges: quote.damageCharges, depositRefund: refund }, reason: reason || undefined });

      const nextBookingConflicts = collisionsFor(b);
      return { ...bookingResponse(b), quote, nextBookingConflicts, ...(receipt ? { receipt } : {}) };
    });
  }) as BookingsService['return'],

  extend: (async (id: string, input: Parameters<BookingsService['extend']>[1], options?: { idempotencyKey?: string }) => {
    await simulate();
    const actor = await currentActor();
    const data = parseInput(extendSchema, input);
    const d = mockDb();

    const plan = (b: MockBooking) => {
      if (b.status !== 'reserved' && b.status !== 'picked_up') throw invalid(b, 'extend', 'Only reserved or picked-up bookings can be extended.');
      const currentEnd = openEnd(b);
      if (data.newEndDate <= currentEnd) throw new ApiError('VALIDATION_FAILED', 'Choose a day after the current return day.', 400, { issues: [{ path: ['newEndDate'], message: 'Choose a day after the current return day.' }] });
      const open = b.lines.map((l, lineIndex) => ({ l, lineIndex })).filter(({ l }) => !l.returnedAt);
      const products = extendProducts(b);
      const linesTo = (end: IsoDay): CartCheckLine[] => open.map(({ l }) => ({ type: 'rental', productId: l.productId, qty: l.qty, startDate: l.startDate, endDate: end > l.endDate ? end : l.endDate }));
      const check = checkCart(linesTo(data.newEndDate), products, d.bookings, d.today, { excludeBookingId: b.id });
      if (!check.ok) {
        // E2: the latest end every line can still reach (P-10 offers it).
        let latestEnd = currentEnd;
        for (let day = addDays(currentEnd, 1); day < data.newEndDate; day = addDays(day, 1)) {
          if (!checkCart(linesTo(day), products, d.bookings, d.today, { excludeBookingId: b.id }).ok) break;
          latestEnd = day;
        }
        const lines = check.lines
          .filter((r) => r.status === 'unavailable' || r.status === 'product_unavailable')
          .map((r) => {
            const { l, lineIndex } = open[r.lineIndex]!;
            return {
              lineIndex,
              productId: l.productId,
              productName: l.name,
              requestedQty: r.requestedQty,
              availableQty: r.availableQty,
              reason: r.reason,
              conflicts: r.conflicts.map((c) => {
                const other = c.bookingId ? d.bookings.find((x) => x.id === c.bookingId) : undefined;
                const sum = other && summarizeBooking(other);
                return { ...c, ...(sum ? { bookingNumber: sum.bookingNumber, customerName: sum.customerName, startDate: sum.startDate } : {}) };
              }),
            };
          });
        throw new ApiError('BOOKING_CONFLICT', latestEnd === currentEnd ? 'This booking can’t be extended: the next booking needs these items.' : 'The items aren’t free for all of those days.', 409, { lines, latestEnd, currentEnd, requestedEnd: data.newEndDate });
      }
      const perLine = open.map(({ l, lineIndex }) => {
        const extra = data.newEndDate > l.endDate ? diffDays(l.endDate, data.newEndDate) : 0;
        return { lineIndex, fee: extensionFeeFor(l, extra), blockedUntil: addDays(data.newEndDate > l.endDate ? data.newEndDate : l.endDate, l.bufferDays) };
      });
      const quote: ExtendQuote = { newEndDate: data.newEndDate, extraDays: diffDays(currentEnd, data.newEndDate), fee: perLine.reduce((n, p) => n + p.fee, 0), perLine };
      return { quote, currentEnd, open };
    };

    if (data.dryRun) return { quote: plan(load(id)).quote };

    return once(options?.idempotencyKey, () => {
      const b = load(id);
      const { quote, currentEnd, open } = plan(b);
      for (const p of data.payments) {
        checkMethod(p.method);
        if (p.kind !== 'extension_fee') throw new ApiError('VALIDATION_FAILED', 'An extension takes extension fee payments only.', 400, { issues: [{ path: ['payments'], message: 'Extension fee payments only.' }] });
      }
      const paying = data.payments.reduce((n, p) => n + p.amount, 0);
      if (paying > quote.fee + bookingMoney(b).balanceDue) throw new ApiError('PAYMENT_EXCEEDS_BALANCE', 'That’s more than what’s due.', 400, { balanceDue: quote.fee + bookingMoney(b).balanceDue });
      const before = open.map(({ l }) => ({ endDate: l.endDate, blockedUntil: l.blockedUntil }));
      for (const { l, lineIndex } of open) {
        if (data.newEndDate <= l.endDate) continue;
        l.endDate = data.newEndDate;
        l.blockedUntil = quote.perLine.find((p) => p.lineIndex === lineIndex)!.blockedUntil;
      }
      (b.extensions ??= []).push({ fromEnd: currentEnd, toEnd: data.newEndDate, at: new Date().toISOString(), fee: quote.fee, byId: actor.id });
      const taken = data.payments.map((p) => record(b, actor.id, { kind: 'extension_fee', direction: 'in', amount: p.amount, method: p.method }));
      const receipt = issueReceipt(b, taken, actor.id);
      audit({ actorId: actor.id, action: 'booking.extend', entity: 'booking', entityId: b.id, before: { endDate: currentEnd, lines: before }, after: { endDate: data.newEndDate, fee: quote.fee }, reason: data.note });
      return { ...bookingResponse(b), quote, ...(receipt ? { receipt } : {}) };
    });
  }) as BookingsService['extend'],

  async cancel(id, input, { idempotencyKey }) {
    await simulate();
    const actor = await currentActor();
    return once(idempotencyKey, () => {
      const data = parseInput(cancelSchema, input);
      const d = mockDb();
      const b = load(id);
      if (b.status === 'picked_up') throw invalid(b, 'cancel', 'The items are out with the customer. Process the return instead.');
      if (b.status !== 'reserved') throw invalid(b, 'cancel', 'Only reserved bookings can be cancelled.');
      const start = b.lines.reduce((m, l) => (l.startDate < m ? l.startDate : m), b.lines[0]!.startDate);
      if (actor.role !== 'admin' && d.today > start) throw new ApiError('FORBIDDEN', 'The rental has started. Ask an admin to cancel it.', 403, { required: ['admin'] });
      const money = bookingMoney(b);
      const total = (kind: string) => data.refunds.filter((r) => r.kind === kind).reduce((n, r) => n + r.amount, 0);
      if (total('refund') > money.paid) throw new ApiError('REFUND_EXCEEDS_PAID', 'That’s more than the customer paid.', 400, { refundable: money.paid });
      if (total('deposit_refund') > money.depositHeld) throw new ApiError('DEPOSIT_REFUND_EXCEEDS_HELD', 'That’s more than the deposit held.', 400, { held: money.depositHeld });
      for (const r of data.refunds) checkMethod(r.method);

      for (const r of data.refunds) record(b, actor.id, { kind: r.kind, direction: 'out', amount: r.amount, method: r.method, note: 'Booking cancelled' });
      b.status = 'cancelled';
      b.cancellation = { at: new Date().toISOString(), byId: actor.id, reason: data.reason, note: data.note };
      audit({ actorId: actor.id, action: 'booking.cancel', entity: 'booking', entityId: b.id, before: { status: 'reserved' }, after: { status: 'cancelled', refunded: total('refund'), depositRefunded: total('deposit_refund') }, reason: data.note ? `${data.reason}: ${data.note}` : data.reason });
      return bookingResponse(b);
    });
  },

  async complete(id, input) {
    await simulate();
    const actor = await currentActor();
    const { note } = parseInput(completeSchema, input);
    const d = mockDb();
    const b = load(id);
    if (b.status !== 'returned') throw invalid(b, 'complete', b.status === 'completed' ? 'This booking is already completed.' : 'Only bookings in cleaning can be marked cleaned.');
    const until = lastBlocked(b);
    // T7: marking ready early shortens the buffer, so it's audited with a reason (D-149).
    if (until > d.today && (note ?? '').length < 3) throw new ApiError('VALIDATION_FAILED', 'Say why the cleaning finished early.', 400, { issues: [{ path: ['note'], message: 'Say why the cleaning finished early.' }] });
    for (const l of b.lines) if (l.blockedUntil > d.today) l.blockedUntil = d.today < l.blockedFrom ? l.blockedFrom : d.today;
    b.status = 'completed';
    b.completedAt = new Date().toISOString();
    audit({ actorId: actor.id, action: 'booking.complete', entity: 'booking', entityId: b.id, before: { status: 'returned', blockedUntil: until }, after: { status: 'completed', blockedUntil: lastBlocked(b) }, reason: note });
    return bookingResponse(b);
  },

  async calendar({ from, to, category, productId, q }) {
    await simulate();
    await currentActor();
    const d = mockDb();
    for (const b of d.bookings) autoComplete(b, d.today);
    const windows: CalendarWindow[] = [];
    const used = new Set<string>();
    for (const b of d.bookings) {
      if (!BLOCKING_STATUSES.includes(b.status)) continue;
      const sum = summarizeBooking(b);
      for (const l of b.lines) {
        const w = effectiveWindow(l, b.status, d.today);
        if (!(w.blockedFrom <= to && w.blockedUntil >= from)) continue;
        used.add(l.productId);
        windows.push({ productId: l.productId, bookingId: b.id, bookingNumber: sum.bookingNumber, customerName: sum.customerName, status: b.status as BookingStatus, qty: l.qty, blockedFrom: w.blockedFrom, endDate: l.endDate, blockedUntil: w.blockedUntil, bufferDays: l.bufferDays, overdue: b.status === 'picked_up' && !l.returnedAt && l.endDate < d.today });
      }
    }
    const products = d.products
      .filter((p) => (p.rentable && p.status !== 'archived') || used.has(p.id))
      .filter((p) => (!category || p.category === category) && (!productId || p.id === productId) && matches(q, p.name, p.sku, p.barcode))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => ({ id: p.id, name: p.name, sku: p.sku, stockQty: p.stockQty, usableQty: p.usableQty, status: p.status }));
    const ids = new Set(products.map((p) => p.id));
    return clone({ from, to, today: d.today, products: isScenario('empty') ? [] : products, windows: windows.filter((w) => ids.has(w.productId)) });
  },

  async uploadPhoto(file) {
    await simulate();
    await currentActor();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new ApiError('VALIDATION_FAILED', 'Use a JPG, PNG or WebP photo.', 400);
    if (file.size > 5 * 1024 * 1024) throw new ApiError('VALIDATION_FAILED', 'Use a photo of 5 MB or less.', 400);
    return { url: URL.createObjectURL(file) };
  },
};
