import { DEPOSIT_OFFSET_METHOD } from '@/lib/booking-constants';
import { addDays, diffDays, toStoreDay } from '@/lib/day';
import { priceCart, staffDiscountLimit } from '@/lib/pricing';
import { bookingCreateSchema, orderPaymentSchema, refundSchema } from '@/validators/booking';
import { z } from 'zod';
import { ApiError } from '../errors';
import type { OrdersService } from '../orders';
import type { CheckoutResult, ProductDTO } from '../types';
import { checkCart, type CartCheckLine } from './availability';
import { audit, bookingDetail, bookingMoney, checkProducts, currentActor, issueNumber, issueReceipt, matches, mockDb, nextId, notFound, orderDetail, parseInput, paymentDTO, requireAdmin, summarizeBooking, summarizeOrder } from './db';
import type { MockBooking, MockLine, MockOrder, MockPayment } from './fixtures';
import { clone, isScenario, paginate, simulate } from './scenario';
import { markWishlistOrdered } from './wishlists';

/* Idempotency (api-contract §1): a replay with the same key returns the first answer (E11, E21). */
const replies = new Map<string, CheckoutResult>();
const paymentReplies = new Map<string, unknown>();
/* ?scenario=conflict: another terminal books the first rental line's item once, just before this checkout (E1). */
let raceDone = false;

function simulateOtherTerminal(lines: CartCheckLine[]) {
  const db = mockDb();
  const line = lines.find((l): l is Extract<CartCheckLine, { type: 'rental' }> => l.type === 'rental');
  const p = line && db.products.find((x) => x.id === line.productId);
  if (!line || !p || raceDone) return;
  raceDone = true;
  const buffer = p.bufferDays ?? db.settings.rental.defaultBufferDays;
  const other = db.customers[db.customers.length - 1]!;
  const orderId = nextId(5);
  const bookingId = nextId(6);
  const bookingNumber = issueNumber('booking');
  db.orders.push({ id: orderId, kind: 'rental', number: bookingNumber, status: 'open', customerId: other.id, saleLines: [], bookingIds: [bookingId], createdById: db.users[3]!.id, createdAt: new Date().toISOString() });
  db.bookings.push({
    id: bookingId, bookingNumber, orderId, customerId: other.id, status: 'reserved', createdAt: new Date().toISOString(),
    lines: [{ productId: p.id, name: p.name, qty: p.usableQty, unitPrice: p.rentalPrice ?? 0, depositAmount: 0, bufferDays: buffer, startDate: line.startDate, endDate: line.endDate, blockedFrom: line.startDate, blockedUntil: addDays(line.endDate, buffer), lineTotal: 0, priceUnit: p.rentalPriceUnit, rentalDays: diffDays(line.startDate, line.endDate) + 1 }],
  });
}

const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Enter an email like name@example.com.'));

export const mockOrders: OrdersService = {
  async list({ from, to, createdBy, status, q, page, pageSize } = {}) {
    await simulate();
    await currentActor();
    const tz = mockDb().settings.timezone;
    const rows = mockDb()
      .orders.filter((o) => {
        const day = toStoreDay(new Date(o.createdAt), tz);
        return (!from || day >= from) && (!to || day <= to) && (!createdBy || o.createdById === createdBy) && (!status || o.status === status);
      })
      .map(summarizeOrder)
      // A receipt number (RCP-…) finds its rental order too (D-192).
      .filter((o) => matches(q, o.number, o.customerName, ...mockDb().receipts.filter((r) => r.orderId === o.id).map((r) => r.number)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return paginate(rows, page, pageSize);
  },

  async get(id) {
    await simulate();
    await currentActor();
    const db = mockDb();
    const o = db.orders.find((x) => x.id === id);
    if (!o) throw notFound('order');
    return {
      order: orderDetail(o),
      payments: db.payments.filter((p) => p.orderId === id).map(paymentDTO),
      bookings: db.bookings.filter((b) => o.bookingIds.includes(b.id)).map(summarizeBooking),
    };
  },

  async create(input, { idempotencyKey }) {
    await simulate();
    const actor = await currentActor();
    if (!idempotencyKey) throw new ApiError('VALIDATION_FAILED', 'Checkout needs an Idempotency-Key.', 400);
    const replay = replies.get(idempotencyKey);
    if (replay) return clone(replay);

    const data = parseInput(bookingCreateSchema, input);
    const db = mockDb();
    const s = db.settings;
    const { today } = db;

    /* Lines: product exists, is active and allows the mode (PRODUCT_UNAVAILABLE / NOT_SELLABLE / NOT_RENTABLE). */
    const products: ProductDTO[] = data.lines.map((line, lineIndex) => {
      const p = db.products.find((x) => x.id === line.productId);
      if (!p || p.status !== 'active') throw new ApiError('PRODUCT_UNAVAILABLE', `${p?.name ?? 'An item'} can’t be booked or sold right now.`, 409, { productId: line.productId, status: p?.status ?? 'missing', lineIndex });
      if (line.type === 'sale' && !p.sellable) throw new ApiError('PRODUCT_NOT_SELLABLE', `${p.name} is for rent only.`, 400, { lineIndex });
      if (line.type === 'rental' && !p.rentable) throw new ApiError('PRODUCT_NOT_RENTABLE', `${p.name} is for sale only.`, 400, { lineIndex });
      if (line.type === 'rental' && line.startDate < today) {
        if (actor.role !== 'admin') throw new ApiError('BACKDATE_NOT_ALLOWED', 'Rentals can’t start before today.', 403);
        if (!data.backdateReason) throw new ApiError('VALIDATION_FAILED', 'Say why this booking starts in the past.', 400, { issues: [{ path: ['backdateReason'], message: 'Say why this booking starts in the past.' }] });
      }
      return p;
    });

    const customer = data.customerId ? db.customers.find((c) => c.id === data.customerId) : undefined;
    if (data.customerId && !customer) throw notFound('customer');

    /* Prices from the server's own product data (E7, E25), discounts as sent. */
    const priceable = data.lines.map((l, i) => ({ type: l.type, qty: l.qty, startDate: l.type === 'rental' ? l.startDate : null, endDate: l.type === 'rental' ? l.endDate : null, product: products[i]! }));
    const totals = priceCart(priceable, s, null, { lineDiscounts: data.lines.map((l) => l.discount) });
    if (actor.role !== 'admin' && totals.discount > staffDiscountLimit(totals.subtotal, s.staffMaxDiscountPercent)) {
      throw new ApiError('FORBIDDEN', s.staffMaxDiscountPercent > 0 ? `Staff can give up to ${s.staffMaxDiscountPercent}% off. Ask an admin for more.` : 'Only an admin can give a discount.', 403, { required: ['admin'] });
    }
    // D-191: each bill is priced on its own lines (each line keeps its share of the cart discount).
    const part = (type: 'sale' | 'rental') => {
      const idx = data.lines.flatMap((l, i) => (l.type === type ? [i] : []));
      return { idx, totals: priceCart(idx.map((i) => priceable[i]!), s, null, { lineDiscounts: idx.map((i) => data.lines[i]!.discount) }) };
    };
    const sale = part('sale');
    const rental = part('rental');

    /* Payments: known methods, the sale bill in full (OQ-36), the minimum rental advance (OQ-14), no overpayment. */
    for (const p of data.payments) {
      if (!s.paymentMethods.includes(p.method)) throw new ApiError('PAYMENT_METHOD_INVALID', `${p.method} isn’t a payment method this store takes.`, 400);
    }
    const paid = (kind: string) => data.payments.filter((p) => p.kind === kind).reduce((n, p) => n + p.amount, 0);
    const over = [
      ['sale', totals.saleTotal],
      ['rental', totals.rentalTotal],
      ['deposit', totals.depositDue],
    ].find(([kind, due]) => paid(kind as string) > (due as number));
    if (over) throw new ApiError('PAYMENT_EXCEEDS_BALANCE', `The ${over[0]} payment is more than what’s due.`, 400, { balanceDue: over[1] });
    if (paid('sale') < totals.saleTotal) throw new ApiError('VALIDATION_FAILED', 'Sales are paid in full at checkout.', 400, { issues: [{ path: ['payments'], message: 'Sales are paid in full at checkout.' }] });
    if (paid('rental') < totals.minPayNow - totals.saleTotal) throw new ApiError('VALIDATION_FAILED', 'This booking needs a larger advance.', 400, { issues: [{ path: ['payments'], message: 'This booking needs a larger advance.' }] });

    /* The hard rule, re-checked at commit. In the mock this is synchronous, so nothing can slip in between (E1). */
    const checkLines = data.lines.map(({ discount: _d, ...l }) => l) as CartCheckLine[];
    if (isScenario('conflict')) simulateOtherTerminal(checkLines);
    const check = checkCart(checkLines, checkProducts(), db.bookings, today);
    if (!check.ok) {
      const gone = check.lines.find((l) => l.status === 'product_unavailable');
      if (gone) throw new ApiError('PRODUCT_UNAVAILABLE', 'An item in the cart can’t be booked or sold right now.', 409, { productId: gone.productId, status: gone.reason, lineIndex: gone.lineIndex });
      const failed = check.lines.filter((l) => l.status === 'unavailable');
      const rentals = failed.filter((l) => l.type === 'rental');
      const detail = (l: (typeof failed)[number]) => ({ lineIndex: l.lineIndex, productId: l.productId, requestedQty: l.requestedQty, availableQty: l.availableQty, conflicts: l.conflicts, nextAvailableStart: l.nextAvailableStart });
      if (rentals.length) throw new ApiError('BOOKING_CONFLICT', rentals.length === 1 ? 'Someone just booked an item for these dates.' : `${rentals.length} items are no longer free for these dates.`, 409, { lines: failed.map(detail) });
      throw new ApiError('STOCK_INSUFFICIENT', 'There isn’t enough stock left for this sale.', 409, { lines: failed.map(detail) });
    }

    /*
     * Commit, all or nothing (D-191): a sale order with the next invoice number (Counter, D-18),
     * a rental order with one booking and the next booking number (D-193), their payments, stock,
     * and a receipt for whatever the rental took in (D-192).
     */
    const now = new Date().toISOString();
    const result: CheckoutResult = {};

    if (sale.idx.length) {
      const orderId = nextId(5);
      const invoiceNumber = issueNumber('invoice');
      const saleLines: MockOrder['saleLines'] = sale.idx.map((i, k) => {
        const p = products[i]!;
        const l = data.lines[i]!;
        // A sale reduces stock for good (E8).
        p.stockQty -= l.qty;
        p.usableQty = Math.max(0, p.usableQty - l.qty);
        p.version += 1;
        return { productId: p.id, name: p.name, qty: l.qty, unitPrice: p.salePrice ?? 0, discount: sale.totals.lines[k]!.discount, tax: sale.totals.lines[k]!.tax };
      });
      const t = sale.totals;
      const order: MockOrder = {
        id: orderId, kind: 'sale', number: invoiceNumber, status: 'paid', customerId: customer?.id, saleLines, bookingIds: [], createdById: actor.id, createdAt: now,
        totals: { subtotal: t.subtotal, discount: t.discount, tax: t.tax, total: t.total, depositDue: 0 },
        discountReason: t.discount > 0 ? data.discountReason : undefined, note: data.note, ...(rental.idx.length ? {} : { wishlistCode: data.wishlistCode }),
      };
      const payments: MockPayment[] = data.payments.filter((p) => p.kind === 'sale').map((p) => ({ id: nextId(7), orderId, kind: p.kind, direction: 'in' as const, amount: p.amount, method: p.method, takenById: actor.id, at: now }));
      db.orders.push(order);
      db.payments.push(...payments);
      result.sale = { order: orderDetail(order), invoiceNumber, payments: payments.map(paymentDTO) };
    }

    if (rental.idx.length) {
      const orderId = nextId(5);
      const bookingNumber = issueNumber('booking');
      const lines: MockLine[] = rental.idx.map((i, k) => {
        const p = products[i]!;
        const l = data.lines[i] as Extract<(typeof data.lines)[number], { type: 'rental' }>;
        const priced = rental.totals.lines[k]!;
        const bufferDays = check.lines[i]!.bufferDays!;
        return {
          productId: p.id, name: p.name, qty: l.qty, unitPrice: p.rentalPrice ?? 0, depositAmount: priced.deposit, bufferDays,
          startDate: l.startDate, endDate: l.endDate, blockedFrom: l.startDate, blockedUntil: addDays(l.endDate, bufferDays), lineTotal: priced.total,
          priceUnit: p.rentalPriceUnit, rentalDays: diffDays(l.startDate, l.endDate) + 1,
        };
      });
      const booking: MockBooking = { id: nextId(6), bookingNumber, orderId, customerId: customer!.id, status: 'reserved', lines, createdAt: now };
      const t = rental.totals;
      const rentPaid = paid('rental');
      const order: MockOrder = {
        id: orderId, kind: 'rental', number: bookingNumber, status: rentPaid >= t.total ? 'paid' : rentPaid > 0 ? 'partially_paid' : 'open',
        customerId: customer!.id, saleLines: [], bookingIds: [booking.id], createdById: actor.id, createdAt: now,
        totals: { subtotal: t.subtotal, discount: t.discount, tax: t.tax, total: t.total, depositDue: t.depositDue },
        discountReason: t.discount > 0 ? data.discountReason : undefined, termsVersion: data.termsVersion, wishlistCode: data.wishlistCode, note: data.note,
      };
      const payments: MockPayment[] = data.payments
        .filter((p) => p.kind !== 'sale')
        .map((p) => ({ id: nextId(7), orderId, bookingId: booking.id, kind: p.kind, direction: 'in' as const, amount: p.amount, method: p.method, takenById: actor.id, at: now }));
      db.orders.push(order);
      db.bookings.push(booking);
      db.payments.push(...payments);
      const receipt = issueReceipt(booking, payments, actor.id);
      audit({ actorId: actor.id, action: 'booking.create', entity: 'booking', entityId: booking.id, after: { status: 'reserved', bookingNumber } });
      result.rental = { order: orderDetail(order), booking: bookingDetail(booking), bookingNumber, payments: payments.map(paymentDTO), ...(receipt ? { receipt } : {}) };
    }

    if (data.wishlistCode) markWishlistOrdered(data.wishlistCode, (result.rental ?? result.sale)!.order.id);
    replies.set(idempotencyKey, clone(result));
    return result;
  },

  async email(id, { to, receiptId } = {}) {
    await simulate();
    await currentActor();
    const db = mockDb();
    const o = db.orders.find((x) => x.id === id);
    if (!o) throw notFound('order');
    // A rental order sends one of its receipts, or the booking slip without one (D-192).
    if (receiptId && !db.receipts.some((r) => r.id === receiptId && r.orderId === o.id)) throw notFound('receipt');
    const address = to ?? db.customers.find((c) => c.id === o.customerId)?.email;
    if (!address) throw new ApiError('VALIDATION_FAILED', 'This customer has no email address. Enter one to send the invoice.', 400, { issues: [{ path: ['to'], message: 'Enter an email address.' }] });
    return { queued: true as const, to: parseInput(emailSchema, address) };
  },

  /* Phase 7: payments and refunds against an order, tied to a booking when they're for one. */
  async addPayment(id, input, { idempotencyKey }) {
    await simulate();
    const actor = await currentActor();
    if (!idempotencyKey) throw new ApiError('VALIDATION_FAILED', 'Payments need an Idempotency-Key.', 400);
    if (paymentReplies.has(idempotencyKey)) return clone(paymentReplies.get(idempotencyKey) as Awaited<ReturnType<OrdersService['addPayment']>>);
    const data = parseInput(orderPaymentSchema, input);
    const db = mockDb();
    const o = db.orders.find((x) => x.id === id);
    if (!o) throw notFound('order');
    if (!db.settings.paymentMethods.includes(data.method)) throw new ApiError('PAYMENT_METHOD_INVALID', `${data.method} isn’t a payment method this store takes.`, 400);
    // A rental order's money is its booking's (D-191).
    const bookingId = data.bookingId ?? (o.kind === 'rental' ? o.bookingIds[0] : undefined);
    const b = bookingId ? db.bookings.find((x) => x.id === bookingId && o.bookingIds.includes(x.id)) : undefined;
    if (bookingId && !b) throw notFound('booking');
    if (b?.status === 'cancelled') throw new ApiError('INVALID_TRANSITION', 'This booking is cancelled.', 409, { from: b.status, action: 'payment' });
    // Deposits are their own balance; everything else pays the booking's (or order's) charges.
    const m = b ? bookingMoney(b) : null;
    const due = data.kind === 'deposit' ? (m ? Math.max(0, m.depositDue - m.depositHeld) : 0) : m ? m.balanceDue : summarizeOrder(o).balanceDue;
    if (data.amount > due) throw new ApiError('PAYMENT_EXCEEDS_BALANCE', due === 0 ? 'Nothing is due.' : 'That’s more than what’s due.', 400, { balanceDue: due });
    const payment: MockPayment = { id: nextId(7), orderId: o.id, ...(b ? { bookingId: b.id } : {}), kind: data.kind, direction: 'in' as const, amount: data.amount, method: data.method, reference: data.reference, takenById: actor.id, at: new Date().toISOString() };
    db.payments.push(payment);
    const receipt = b ? issueReceipt(b, [payment], actor.id) : undefined;
    audit({ actorId: actor.id, action: 'payment', entity: 'payment', entityId: payment.id, after: { kind: data.kind, amount: data.amount, method: data.method } });
    const result = { payment: paymentDTO(payment), balanceDue: b ? bookingMoney(b).balanceDue : summarizeOrder(o).balanceDue, ...(receipt ? { receipt } : {}) };
    paymentReplies.set(idempotencyKey, clone(result));
    return result;
  },

  async refund(id, input, { idempotencyKey }) {
    await simulate();
    const actor = await requireAdmin();
    if (!idempotencyKey) throw new ApiError('VALIDATION_FAILED', 'Refunds need an Idempotency-Key.', 400);
    if (paymentReplies.has(idempotencyKey)) return clone(paymentReplies.get(idempotencyKey) as Awaited<ReturnType<OrdersService['refund']>>);
    const data = parseInput(refundSchema, input);
    const db = mockDb();
    const o = db.orders.find((x) => x.id === id);
    if (!o) throw notFound('order');
    if (!db.settings.paymentMethods.includes(data.method)) throw new ApiError('PAYMENT_METHOD_INVALID', `${data.method} isn’t a payment method this store takes.`, 400);
    const b = data.bookingId ? db.bookings.find((x) => x.id === data.bookingId && o.bookingIds.includes(x.id)) : undefined;
    if (data.bookingId && !b) throw notFound('booking');
    if (data.kind === 'deposit_refund') {
      const held = b ? bookingMoney(b).depositHeld : 0;
      if (data.amount > held) throw new ApiError('DEPOSIT_REFUND_EXCEEDS_HELD', 'That’s more than the deposit held.', 400, { held });
    } else {
      const ps = db.payments.filter((p) => (b ? p.bookingId === b.id : p.orderId === o.id) && p.method !== DEPOSIT_OFFSET_METHOD);
      const refundable = ps.filter((p) => p.direction === 'in' && p.kind !== 'deposit').reduce((n, p) => n + p.amount, 0) - ps.filter((p) => p.kind === 'refund').reduce((n, p) => n + p.amount, 0);
      if (data.amount > refundable) throw new ApiError('REFUND_EXCEEDS_PAID', 'That’s more than the customer paid.', 400, { refundable: Math.max(0, refundable) });
    }
    const payment = { id: nextId(7), orderId: o.id, ...(b ? { bookingId: b.id } : {}), kind: data.kind, direction: 'out' as const, amount: data.amount, method: data.method, note: data.reason, takenById: actor.id, at: new Date().toISOString() };
    db.payments.push(payment);
    audit({ actorId: actor.id, action: data.kind === 'deposit_refund' ? 'deposit.refund' : 'refund', entity: 'payment', entityId: payment.id, after: { kind: data.kind, amount: data.amount, method: data.method }, reason: data.reason });
    const result = { payment: paymentDTO(payment), order: orderDetail(o) };
    paymentReplies.set(idempotencyKey, clone(result));
    return result;
  },
};
