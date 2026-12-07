import 'server-only';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { checkCart, type CartCheckLine, type CartCheckProduct } from '@/lib/availability';
import { computeBlockWindow, dayToDate, toStoreDay, type IsoDay } from '@/lib/dates';
import { priceCart, staffDiscountLimit, type CartTotals, type PriceableLine } from '@/lib/pricing';
import { Booking } from '@/models/Booking';
import { Customer } from '@/models/Customer';
import { Order } from '@/models/Order';
import { Product } from '@/models/Product';
import { Receipt } from '@/models/Receipt';
import { User } from '@/models/User';
import { Wishlist } from '@/models/Wishlist';
import type { AvailabilityLineResult, CheckoutResult, OrderQuote, QuoteTotals } from '@/services/types';
import type { BookingCreateData, OrderQuoteInput } from '@/validators/booking';
import type { UserActor } from './actor';
import type { AuditEntry } from './audit';
import { holds } from './authorize';
import { bookingDetail, orderDto, orderPayments } from './booking-views';
import { withTransaction } from './db';
import { ApiFailure, failures } from './errors';
import { checkMethod, issueInvoiceNumber, issueNumber, postPayments, refreshOrderStatus } from './ledger';
import { setWhatsAppConsent } from './notifications/consent';
import { dedupeKeys, enqueue } from './notifications/outbox';
import { loadBlockingBookings } from './product-availability';
import { getStoreSettings, type StoredSettings } from './settings';

/*
 * Checkout (T1, booking-state-machine §3) and its quote. The hard rule, enforced here:
 *
 *   1. Inside one transaction, `$inc availabilityRev` on every product in the cart (sorted ids).
 *      Two checkouts for the same product write the same document, so MongoDB aborts one with a
 *      write conflict; withTransaction retries it from the top.
 *   2. Re-read the products and the blocking bookings through the transaction's session, re-price
 *      from the database and StoreSettings (client prices don't exist in the schema), and re-run
 *      the pure checkCart(). A retried loser now sees the winner's booking and gets 409.
 *   3. Write the orders, the booking, the payments, the receipt, the counters and the audit rows.
 *
 * Nobody can override a conflict. Idempotency: apiRoute replays a finished request; a re-run after
 * a crash finds the order by its unique `idempotencyKey` and answers with it.
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;
type Ctx = { actor: UserActor; req: Request; audit: Audit };

interface ProductRow {
  _id: Types.ObjectId;
  name: string;
  sku: string;
  status: string;
  rentable: boolean;
  sellable: boolean;
  usableQty: number;
  salePrice?: number | null;
  rentalPrice?: number | null;
  rentalPriceUnit: 'per_rental' | 'per_day';
  depositAmount?: number | null;
  bufferDays?: number | null;
}

const PRODUCT_FIELDS = { name: 1, sku: 1, status: 1, rentable: 1, sellable: 1, usableQty: 1, salePrice: 1, rentalPrice: 1, rentalPriceUnit: 1, depositAmount: 1, bufferDays: 1 };

type Line = BookingCreateData['lines'][number];
type RentalLine = Extract<Line, { type: 'rental' }>;

const validation = (path: string, message: string) => new ApiFailure('VALIDATION_FAILED', message, { issues: [{ code: 'custom', path: [path], message }] });

export interface Plan {
  settings: StoredSettings;
  today: IsoDay;
  products: ProductRow[];
  priceable: PriceableLine[];
  totals: CartTotals;
  part: { sale: { idx: number[]; totals: CartTotals }; rental: { idx: number[]; totals: CartTotals } };
  check: { ok: boolean; lines: AvailabilityLineResult[] };
  backdated: boolean;
}

/**
 * Prices and checks a cart on the server. `strict` (checkout) throws the first problem; a quote
 * reports availability per line instead. Every amount comes from the products and StoreSettings;
 * the only money a client sends is each line's discount share, capped for Staff.
 */
async function plan(input: { lines: Line[]; customerId?: string; backdateReason?: string }, ctx: Ctx, opts: { session?: ClientSession; strict: boolean }): Promise<Plan> {
  const session = opts.session ?? null;
  // Money paths read the settings fresh (B2: the cache is 30 s per instance).
  const settings = await getStoreSettings({ fresh: true });
  const today = toStoreDay(new Date(), settings.timezone);
  const ids = [...new Set(input.lines.map((l) => l.productId))];
  const rows = await Product.find({ _id: { $in: ids } }, PRODUCT_FIELDS).session(session).lean<ProductRow[]>();
  const byId = new Map(rows.map((p) => [String(p._id), p]));

  const products = input.lines.map((line, lineIndex) => {
    const p = byId.get(line.productId);
    if (!p || p.status !== 'active') {
      if (!opts.strict) return p;
      throw new ApiFailure('PRODUCT_UNAVAILABLE', `${p?.name ?? 'An item'} can’t be booked or sold right now.`, { productId: line.productId, status: p?.status ?? 'missing', lineIndex });
    }
    if (line.type === 'sale' && !p.sellable) throw new ApiFailure('PRODUCT_NOT_SELLABLE', `${p.name} is for rent only.`, { lineIndex });
    if (line.type === 'rental' && !p.rentable) throw new ApiFailure('PRODUCT_NOT_RENTABLE', `${p.name} is for sale only.`, { lineIndex });
    return p;
  });

  // E9: a start before the store's today needs the backdate capability and a reason.
  const backdated = input.lines.some((l) => l.type === 'rental' && l.startDate < today);
  if (backdated) {
    if (!holds(ctx.actor, 'bookings:backdate')) {
      await ctx.audit({ action: 'access.denied', outcome: 'denied', entity: 'permission', entityId: 'bookings:backdate', meta: { method: ctx.req.method, route: new URL(ctx.req.url).pathname } });
      throw new ApiFailure('BACKDATE_NOT_ALLOWED', 'Rentals can’t start before today.');
    }
    if ((input.backdateReason ?? '').length < 3) throw validation('backdateReason', 'Say why this booking starts in the past.');
  }

  if (input.customerId) {
    const customer = await Customer.exists({ _id: input.customerId, mergedInto: { $exists: false }, anonymisedAt: { $exists: false } }).session(session);
    if (!customer) throw failures.notFound('That customer');
  }

  const priced = (p: ProductRow | undefined) => ({
    salePrice: p?.salePrice ?? undefined,
    rentalPrice: p?.rentalPrice ?? undefined,
    rentalPriceUnit: p?.rentalPriceUnit ?? 'per_rental',
    depositAmount: p?.depositAmount ?? undefined,
    bufferDays: p?.bufferDays ?? undefined,
  });
  const priceable: PriceableLine[] = input.lines.map((l, i) => ({ type: l.type, qty: l.qty, startDate: l.type === 'rental' ? l.startDate : null, endDate: l.type === 'rental' ? l.endDate : null, product: priced(products[i]) }));
  const discounts = input.lines.map((l) => l.discount);
  const totals = priceCart(priceable, settings, null, { lineDiscounts: discounts });

  // OQ-15: Staff discount up to staffMaxDiscountPercent of the subtotal; more needs orders:discount_any.
  if (totals.discount > staffDiscountLimit(totals.subtotal, settings.staffMaxDiscountPercent) && !holds(ctx.actor, 'orders:discount_any')) {
    await ctx.audit({ action: 'access.denied', outcome: 'denied', entity: 'permission', entityId: 'orders:discount_any', meta: { method: ctx.req.method, route: new URL(ctx.req.url).pathname } });
    const max = settings.staffMaxDiscountPercent;
    throw new ApiFailure('FORBIDDEN', max > 0 ? `Staff can give up to ${max}% off. Ask an admin for more.` : 'Only an admin can give a discount.', { required: ['orders:discount_any'] });
  }

  // D-191: each bill is priced on its own lines, each keeping its share of the discount.
  const part = (type: 'sale' | 'rental') => {
    const idx = input.lines.flatMap((l, i) => (l.type === type ? [i] : []));
    return { idx, totals: priceCart(idx.map((i) => priceable[i]!), settings, null, { lineDiscounts: idx.map((i) => discounts[i]!) }) };
  };

  // The hard rule on the bookings read through this session (under the product lock at checkout).
  const checkProducts = new Map<string, CartCheckProduct>(
    rows.map((p) => [String(p._id), { id: String(p._id), status: p.status, rentable: p.rentable, sellable: p.sellable, usableQty: p.usableQty, bufferDays: p.bufferDays ?? settings.rental.defaultBufferDays }])
  );
  const from = input.lines.reduce((m, l) => (l.type === 'rental' && l.startDate < m ? l.startDate : m), today);
  const { windows } = await loadBlockingBookings(ids, from, today, { session: opts.session });
  const checkLines = input.lines.map((l): CartCheckLine => (l.type === 'rental' ? { type: 'rental', productId: l.productId, qty: l.qty, startDate: l.startDate, endDate: l.endDate } : { type: 'sale', productId: l.productId, qty: l.qty }));
  const check = checkCart(checkLines, checkProducts, windows, today);

  if (opts.strict && !check.ok) {
    const gone = check.lines.find((l) => l.status === 'product_unavailable');
    if (gone) throw new ApiFailure('PRODUCT_UNAVAILABLE', 'An item in the cart can’t be booked or sold right now.', { productId: gone.productId, status: gone.reason, lineIndex: gone.lineIndex });
    const failed = check.lines.filter((l) => l.status === 'unavailable');
    const detail = (l: AvailabilityLineResult) => ({ lineIndex: l.lineIndex, productId: l.productId, requestedQty: l.requestedQty, availableQty: l.availableQty, conflicts: l.conflicts, ...(l.nextAvailableStart ? { nextAvailableStart: l.nextAvailableStart } : {}) });
    const rentals = failed.filter((l) => l.type === 'rental');
    if (rentals.length) {
      const name = byId.get(rentals[0]!.productId)?.name ?? 'An item';
      throw new ApiFailure('BOOKING_CONFLICT', rentals.length === 1 ? `${name} is no longer available for these dates.` : `${rentals.length} items are no longer available for these dates.`, { lines: failed.map(detail) });
    }
    throw new ApiFailure('STOCK_INSUFFICIENT', 'There isn’t enough stock left for this sale.', { lines: failed.map(detail) });
  }

  return { settings, today, products: products as ProductRow[], priceable, totals, part: { sale: part('sale'), rental: part('rental') }, check, backdated };
}

function quoteTotals(idx: number[], t: CartTotals): QuoteTotals {
  return {
    subtotal: t.subtotal,
    discount: t.discount,
    tax: t.tax,
    total: t.total,
    depositDue: t.depositDue,
    taxRate: t.taxRate,
    lines: t.lines.map((l, k) => ({ lineIndex: idx[k]!, gross: l.gross ?? 0, discount: l.discount, tax: l.tax, total: l.total, deposit: l.deposit, ...(l.rentalDays ? { rentalDays: l.rentalDays } : {}) })),
  };
}

/** POST /api/orders/quote: priced and checked on the server, nothing written or held. */
export async function quoteOrder(input: OrderQuoteInput & { lines: Line[] }, ctx: Ctx): Promise<OrderQuote> {
  const p = await plan(input, ctx, { strict: false });
  return {
    ...(p.part.sale.idx.length ? { sale: quoteTotals(p.part.sale.idx, p.part.sale.totals) } : {}),
    ...(p.part.rental.idx.length ? { rental: quoteTotals(p.part.rental.idx, p.part.rental.totals) } : {}),
    depositDue: p.totals.depositDue,
    minPayNow: p.totals.minPayNow,
    availability: { ok: p.check.ok, today: p.today, lines: p.check.lines },
  };
}

/* ---------- checkout ---------- */

function checkPayments(data: BookingCreateData, p: Plan) {
  for (const pay of data.payments) checkMethod(pay.method, p.settings);
  const paid = (kind: string) => data.payments.filter((x) => x.kind === kind).reduce((n, x) => n + x.amount, 0);
  const due: [string, number][] = [
    ['sale', p.totals.saleTotal],
    ['rental', p.totals.rentalTotal],
    ['deposit', p.totals.depositDue],
  ];
  const over = due.find(([kind, amount]) => paid(kind) > amount);
  if (over) throw new ApiFailure('PAYMENT_EXCEEDS_BALANCE', `The ${over[0]} payment is more than what’s due.`, { balanceDue: over[1] });
  // OQ-36: a sale is paid in full at checkout; OQ-14: a rental takes at least the minimum advance.
  if (paid('sale') < p.totals.saleTotal) throw validation('payments', 'Sales are paid in full at checkout.');
  if (paid('rental') < p.totals.minPayNow - p.totals.saleTotal) throw validation('payments', 'This booking needs a larger advance.');
}

const orderTotals = (t: CartTotals, settings: StoredSettings, depositDue: number) => ({
  subtotal: t.subtotal,
  discount: t.discount,
  tax: t.tax,
  total: t.total,
  depositDue,
  taxMode: settings.tax.mode,
  taxRate: t.taxRate,
});

/** The answer for orders that exist (a fresh checkout, or a re-run that found them). */
async function checkoutResult(sale: Types.ObjectId | undefined, rental: { orderId: Types.ObjectId; bookingId: Types.ObjectId } | undefined): Promise<CheckoutResult> {
  const result: CheckoutResult = {};
  if (sale) {
    const order = await orderDto(sale);
    result.sale = { order, invoiceNumber: order.number, payments: await orderPayments(sale) };
  }
  if (rental) {
    // The checkout's receipt is the booking's first one (D-192).
    const first = await Receipt.findOne({ bookingId: rental.bookingId }, { _id: 1 }).sort({ at: 1, _id: 1 }).lean<{ _id: Types.ObjectId }>();
    const [order, detail] = await Promise.all([orderDto(rental.orderId), bookingDetail(String(rental.bookingId), first ? { receiptId: first._id } : {})]);
    result.rental = { order, booking: detail.booking, bookingNumber: detail.booking.bookingNumber, payments: await orderPayments(rental.orderId), ...(detail.receipt ? { receipt: detail.receipt } : {}) };
  }
  return result;
}

/** POST /api/orders (T1). One transaction for both bills of a mixed cart, or neither (D-191). */
export async function createOrder(data: BookingCreateData, ctx: Ctx & { idempotencyKey: string }): Promise<CheckoutResult> {
  const actorId = ctx.actor.id;
  const key = `${actorId}:${ctx.idempotencyKey}`;
  const productIds = [...new Set(data.lines.map((l) => l.productId))].sort();

  const made = await withTransaction(async (session) => {
    // A re-run after a crash: the first run's orders carry this key (unique index).
    const earlier = await Order.find({ idempotencyKey: { $in: [key, `${key}:sale`, `${key}:rental`] } }, { kind: 1, bookingIds: 1 })
      .session(session)
      .lean<{ _id: Types.ObjectId; kind: 'sale' | 'rental'; bookingIds: Types.ObjectId[] }[]>();
    if (earlier.length) {
      const r = earlier.find((o) => o.kind === 'rental');
      return { sale: earlier.find((o) => o.kind === 'sale')?._id, rental: r ? { orderId: r._id, bookingId: r.bookingIds[0]! } : undefined };
    }

    // 1. The lock: every product in the cart, in a fixed order.
    for (const id of productIds) {
      const hit = await Product.updateOne({ _id: id }, { $inc: { availabilityRev: 1 } }, { session });
      if (hit.matchedCount === 0) throw new ApiFailure('PRODUCT_UNAVAILABLE', 'An item in the cart can’t be booked or sold right now.', { productId: id, status: 'missing', lineIndex: data.lines.findIndex((l) => l.productId === id) });
    }
    // 2. Price and check again under the lock.
    const p = await plan(data, ctx, { session, strict: true });
    checkPayments(data, p);

    if (data.salesStaffId && !(await User.exists({ _id: data.salesStaffId, status: 'active', deletedAt: { $exists: false } }).session(session))) {
      throw validation('salesStaffId', 'That team member isn’t active. Choose someone else.');
    }

    // A wishlist from the kiosk: open (this checkout claims it) or claimed by this person (B6 builds the rest).
    let wishlistId: Types.ObjectId | undefined;
    if (data.wishlistCode) {
      const w = await Wishlist.findOne({ code: data.wishlistCode }, { status: 1, claimedBy: 1, claimedAt: 1, orderId: 1 })
        .sort({ createdAt: -1 })
        .session(session)
        .lean<{ _id: Types.ObjectId; status: string; claimedBy?: Types.ObjectId; claimedAt?: Date; orderId?: Types.ObjectId }>();
      if (w) {
        const mine = w.status === 'open' || (w.status === 'claimed' && String(w.claimedBy) === actorId && !w.orderId);
        if (!mine) throw new ApiFailure('WISHLIST_CLAIMED', 'Another till already has this list.', { claimedBy: String(w.claimedBy ?? ''), claimedAt: w.claimedAt?.toISOString(), ...(w.orderId ? { orderId: String(w.orderId) } : {}) });
        wishlistId = w._id;
      }
    }

    const now = new Date();
    const paid = (kind: string) => data.payments.filter((x) => x.kind === kind);
    const common = { customerId: data.customerId, createdBy: actorId, salesStaffId: data.salesStaffId, termsVersion: p.settings.terms.version, ...(wishlistId ? { wishlistId } : {}) };
    const discountReason = (t: CartTotals) => (t.discount > 0 && data.discountReason ? { discountReason: data.discountReason } : {});
    const mixed = p.part.sale.idx.length > 0 && p.part.rental.idx.length > 0;
    let saleId: Types.ObjectId | undefined;
    let rental: { orderId: Types.ObjectId; bookingId: Types.ObjectId } | undefined;

    // 3a. The sale bill: invoice number, lines at today's prices, stock down for good (E8).
    if (p.part.sale.idx.length) {
      const t = p.part.sale.totals;
      saleId = new mongoose.Types.ObjectId();
      const number = await issueInvoiceNumber(p.settings, p.today, session);
      const saleLines = p.part.sale.idx.map((i, k) => {
        const prod = p.products[i]!;
        return { productId: prod._id, nameSnapshot: prod.name, skuSnapshot: prod.sku, qty: data.lines[i]!.qty, unitPrice: prod.salePrice ?? 0, discount: t.lines[k]!.discount, tax: t.lines[k]!.tax };
      });
      for (const l of saleLines) {
        const sold = await Product.updateOne({ _id: l.productId, usableQty: { $gte: l.qty }, stockQty: { $gte: l.qty } }, { $inc: { stockQty: -l.qty, usableQty: -l.qty, version: 1 } }, { session });
        if (sold.modifiedCount !== 1) throw new ApiFailure('STOCK_INSUFFICIENT', 'There isn’t enough stock left for this sale.', { lines: [] });
      }
      await Order.create([{ _id: saleId, kind: 'sale', number, saleLines, bookingIds: [], totals: orderTotals(t, p.settings, 0), status: 'paid', idempotencyKey: mixed ? `${key}:sale` : key, ...common, ...discountReason(t) }], { session });
      await postPayments({ orderId: saleId }, paid('sale').map((x) => ({ kind: 'sale', direction: 'in', amount: x.amount, method: x.method, reference: x.reference })), { actorId, settings: p.settings, today: p.today, session, audit: ctx.audit, at: now });
      await ctx.audit({ action: 'order.create', entity: 'order', entityId: String(saleId), after: { kind: 'sale', number, total: t.total, discount: t.discount, lines: saleLines.length }, reason: t.discount > 0 ? data.discountReason : undefined }, { session });
    }

    // 3b. The rental bill and its booking: snapshots of price, deposit and buffer per line (E7, E25).
    if (p.part.rental.idx.length) {
      const t = p.part.rental.totals;
      const orderId = new mongoose.Types.ObjectId();
      const bookingId = new mongoose.Types.ObjectId();
      const bookingNumber = await issueNumber('booking', p.settings, p.today, session);
      const lines = p.part.rental.idx.map((i, k) => {
        const prod = p.products[i]!;
        const l = data.lines[i] as RentalLine;
        const bufferDays = p.check.lines[i]!.bufferDays ?? p.settings.rental.defaultBufferDays;
        const start = dayToDate(l.startDate);
        const end = dayToDate(l.endDate);
        return { productId: prod._id, nameSnapshot: prod.name, qty: l.qty, unitPrice: prod.rentalPrice ?? 0, depositAmount: t.lines[k]!.deposit, bufferDays, priceUnit: prod.rentalPriceUnit, rentalDays: t.lines[k]!.rentalDays ?? 1, lineTotal: t.lines[k]!.total, startDate: start, endDate: end, ...computeBlockWindow(start, end, bufferDays) };
      });
      await Order.create([{ _id: orderId, kind: 'rental', number: bookingNumber, saleLines: [], bookingIds: [bookingId], totals: orderTotals(t, p.settings, t.depositDue), status: 'open', idempotencyKey: mixed ? `${key}:rental` : key, ...common, ...discountReason(t) }], { session });
      await Booking.create([{ _id: bookingId, bookingNumber, orderId, customerId: data.customerId, status: 'reserved', lines, createdBy: actorId, ...(p.backdated ? { backdate: { by: actorId, reason: data.backdateReason } } : {}) }], { session });
      const pays = data.payments.filter((x) => x.kind !== 'sale').map((x) => ({ kind: x.kind, direction: 'in' as const, amount: x.amount, method: x.method, reference: x.reference }));
      await postPayments({ orderId, bookingId, bookingNumber }, pays, { actorId, settings: p.settings, today: p.today, session, audit: ctx.audit, at: now });
      await refreshOrderStatus(orderId, session);
      await ctx.audit({ action: 'order.create', entity: 'order', entityId: String(orderId), after: { kind: 'rental', number: bookingNumber, total: t.total, discount: t.discount, depositDue: t.depositDue }, reason: t.discount > 0 ? data.discountReason : undefined }, { session });
      const booked = p.part.rental.idx.map((i) => data.lines[i] as RentalLine);
      await ctx.audit({ action: 'booking.create', entity: 'booking', entityId: String(bookingId), after: { status: 'reserved', bookingNumber, lines: booked.map((l) => ({ productId: l.productId, qty: l.qty, startDate: l.startDate, endDate: l.endDate })) } }, { session });
      if (p.backdated) await ctx.audit({ action: 'booking.backdate', entity: 'booking', entityId: String(bookingId), after: { startDates: booked.map((l) => l.startDate), today: p.today }, reason: data.backdateReason }, { session });
      rental = { orderId, bookingId };
    }

    if (wishlistId) {
      await Wishlist.updateOne({ _id: wishlistId }, { $set: { status: 'claimed', claimedBy: actorId, claimedAt: now, orderId: rental?.orderId ?? saleId } }, { session });
    }

    // 4. The bills on WhatsApp (docs/whatsapp): consent given at the till, and one outbox row per
    //    bill in this transaction; the route sends them after the response, so checkout never waits.
    if (data.customerId) {
      if (data.whatsapp) await setWhatsAppConsent(data.customerId, { ...data.whatsapp, source: 'pos' }, { actorId, audit: ctx.audit, settings: p.settings, session, now });
      await enqueue(
        [
          ...(saleId ? [{ type: 'sale_bill' as const, dedupeKey: dedupeKeys.bill(saleId), orderId: saleId, customerId: data.customerId }] : []),
          ...(rental ? [{ type: 'rental_bill' as const, dedupeKey: dedupeKeys.bill(rental.orderId), orderId: rental.orderId, bookingId: rental.bookingId, customerId: data.customerId, document: 'invoice' as const }] : []),
        ],
        { session, now }
      );
    }
    return { sale: saleId, rental };
  });

  return checkoutResult(made.sale, made.rental);
}
