import 'server-only';
import mongoose, { type ClientSession, type QueryFilter, type Types } from 'mongoose';
import { effectiveWindow, usedOn, type WindowLine } from '@/lib/availability';
import type { CancelReason, ReturnCondition } from '@/lib/booking-constants';
import { BLOCKING_STATUSES, STORED_BOOKING_STATUSES } from '@/lib/constants';
import { addDays, dateToDay, dayToDate, storeDayStart, type IsoDay } from '@/lib/dates';
import type { InvoiceTotals } from '@/lib/money';
import { AuditLog } from '@/models/AuditLog';
import { Booking } from '@/models/Booking';
import { Customer } from '@/models/Customer';
import { Order } from '@/models/Order';
import { Payment } from '@/models/Payment';
import { Product } from '@/models/Product';
import { Receipt } from '@/models/Receipt';
import { ReturnRecord } from '@/models/ReturnRecord';
import { User } from '@/models/User';
import type {
  AuditDTO,
  BookingCollision,
  BookingCounts,
  BookingDetailResponse,
  BookingDTO,
  BookingSummary,
  CustomerDTO,
  OrderDTO,
  OrderSummary,
  Paged,
  PaymentDTO,
  PaymentKind,
  ReceiptDTO,
  ReturnRecordDTO,
} from '@/services/types';
import type { BookingCountsParams, BookingListParams, OrderListParams } from '@/validators/booking';
import { bookingSummary, lineDto, loadOrderLedger, moneyBook, orderSummary, type BookingRow, type OrderRow, type PaymentRow, type ReturnRow } from './booking-money';
import { customerDto, searchFilter, type CustomerRow } from './customers';
import { failures } from './errors';
import { loadBlockingBookings, storeToday } from './product-availability';
import { getStoreSettings } from './settings';
import { objectStore } from './storage';
import { PRIVATE_URL_TTL_SEC } from './uploads';

/*
 * The read side of the booking engine (B5): booking and order DTOs, lists, counts and the detail
 * every action answers with. Money comes from the stored ledger through booking-money.ts (the
 * same invoiceTotals() the screens use, D-198), customers are masked (customerDto, B4), and
 * condition photos are private keys presigned per response for 15 minutes (D-159).
 */

type Id = Types.ObjectId | string;

export interface FullBookingRow extends BookingRow {
  pickedUpOn?: Date | null;
  pickup?: { at?: Date | null; by?: Types.ObjectId | null; idChecked?: boolean | null; idNote?: string | null; photoKeys?: string[]; note?: string | null; overrideReason?: string | null } | null;
  cancellation?: { at?: Date | null; by?: Types.ObjectId | null; reason?: CancelReason | null; note?: string | null } | null;
  notes?: string | null;
  completedAt?: Date | null;
  completedOn?: Date | null;
}

interface FullOrderRow extends OrderRow {
  createdBy: Types.ObjectId;
  salesStaffId?: Types.ObjectId | null;
}

interface PaymentDocRow extends PaymentRow {
  _id: Types.ObjectId;
  kind: PaymentKind;
  reference?: string | null;
  takenBy: Types.ObjectId;
  at: Date;
  receiptId?: Types.ObjectId | null;
}

interface ReceiptRow {
  _id: Types.ObjectId;
  number: string;
  bookingId: Types.ObjectId;
  at: Date;
  takenBy: Types.ObjectId;
}

interface ReturnDocRow extends ReturnRow {
  returnedAt: Date;
  condition: ReturnCondition;
  damageNotes?: string | null;
  photoKeys?: string[];
  depositRefunded: number;
  processedBy: Types.ObjectId;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const UNKNOWN_CUSTOMER = 'Unknown customer';

/* ---------- small DTO helpers ---------- */

export type NameOf = (id: unknown) => { id: string; name: string };

/** User names for "taken by", "processed by" and the history; the system actor reads "Automatic". */
export async function userNames(ids: unknown[]): Promise<NameOf> {
  const unique = [...new Set(ids.filter(Boolean).map(String))].filter((id) => mongoose.isValidObjectId(id));
  const rows = unique.length ? await User.find({ _id: { $in: unique } }, { name: 1 }).lean<{ _id: Types.ObjectId; name: string }[]>() : [];
  const names = new Map(rows.map((u) => [String(u._id), u.name]));
  return (id) => (!id || id === 'system' ? { id: 'system', name: 'Automatic' } : { id: String(id), name: names.get(String(id)) ?? 'Former staff' });
}

async function customersById(ids: Id[]): Promise<Map<string, CustomerDTO>> {
  const unique = [...new Set(ids.map(String))];
  const rows = unique.length ? await Customer.find({ _id: { $in: unique } }).lean<CustomerRow[]>() : [];
  return new Map(rows.map((c) => [String(c._id), customerDto(c)]));
}

function paymentDto(p: PaymentDocRow, by: NameOf, receiptNumber?: string): PaymentDTO {
  return {
    id: String(p._id),
    kind: p.kind,
    direction: p.direction,
    amount: p.amount,
    method: p.method,
    ...(p.reference ? { reference: p.reference } : {}),
    takenBy: by(p.takenBy),
    at: p.at.toISOString(),
    ...(receiptNumber ? { receiptNumber } : {}),
  };
}

/** Private condition photos: a 15-minute link per key, never a stored URL (api-contract §5 #5). */
async function photoUrls(keys: string[] | undefined): Promise<string[]> {
  if (!keys?.length) return [];
  const store = await objectStore();
  return Promise.all(keys.map((k) => store.presignGet(k, PRIVATE_URL_TTL_SEC)));
}

function bookingDto(b: FullBookingRow, t: InvoiceTotals, customer: CustomerDTO, by: NameOf, pickupPhotos: string[]): BookingDTO {
  return {
    id: String(b._id),
    orderId: String(b.orderId),
    bookingNumber: b.bookingNumber,
    customer,
    status: b.status,
    lines: b.lines.map(lineDto),
    extensions: (b.extensions ?? []).map((e) => ({ fromEnd: e.fromEnd ? dateToDay(e.fromEnd) : '', toEnd: e.toEnd ? dateToDay(e.toEnd) : '', at: e.at?.toISOString() ?? '', fee: e.fee, by: by(e.by) })),
    rentalTotal: t.rentalTotal,
    extensionFees: t.fees.extension,
    lateFees: t.fees.late,
    damageCharges: t.fees.damage,
    paid: t.paid,
    depositDue: t.depositDue,
    depositHeld: t.depositHeld,
    depositRefunded: t.depositRefunded,
    balanceDue: t.balanceDue,
    createdAt: b.createdAt.toISOString(),
    ...(b.pickup?.at ? { pickedUpAt: b.pickup.at.toISOString() } : {}),
    ...(b.notes ? { notes: b.notes } : {}),
    ...(b.pickup?.at
      ? {
          pickup: {
            at: b.pickup.at.toISOString(),
            by: by(b.pickup.by),
            idChecked: Boolean(b.pickup.idChecked),
            ...(b.pickup.idNote ? { idNote: b.pickup.idNote } : {}),
            photos: pickupPhotos,
            ...(b.pickup.note ? { note: b.pickup.note } : {}),
            ...(b.pickup.overrideReason ? { overrideReason: b.pickup.overrideReason } : {}),
          },
        }
      : {}),
    ...(b.cancellation?.at && b.cancellation.reason
      ? { cancellation: { at: b.cancellation.at.toISOString(), by: by(b.cancellation.by), reason: b.cancellation.reason, ...(b.cancellation.note ? { note: b.cancellation.note } : {}) } }
      : {}),
    ...(b.completedAt ? { completedAt: b.completedAt.toISOString() } : {}),
  };
}

/* ---------- summaries ---------- */

/** List rows for these bookings: money from their own ledger, the customer masked. */
export async function summarizeBookings(rows: BookingRow[], today: IsoDay): Promise<BookingSummary[]> {
  if (!rows.length) return [];
  const ids = rows.map((b) => b._id);
  const [orders, payments, returns, customers] = await Promise.all([
    Order.find({ _id: { $in: [...new Set(rows.map((b) => String(b.orderId)))] } }).lean<OrderRow[]>(),
    Payment.find({ bookingId: { $in: ids } }, { orderId: 1, bookingId: 1, kind: 1, direction: 1, amount: 1, method: 1 }).lean<PaymentRow[]>(),
    ReturnRecord.find({ bookingId: { $in: ids } }).lean<ReturnRow[]>(),
    customersById(rows.map((b) => b.customerId)),
  ]);
  const money = moneyBook({ bookings: rows, orders, payments, returns });
  return rows.map((b) => bookingSummary(b, money, today, customers.get(String(b.customerId)) ?? { name: UNKNOWN_CUSTOMER }));
}

/* ---------- collisions (E3, E5) ---------- */

const minDay = (days: IsoDay[]) => days.reduce((m, d) => (d < m ? d : m));

/**
 * Later bookings this one now starves (E3 late return, E5 a unit out of service): some day of
 * their window has more units blocked than the product has, counting overdue items as still out
 * (D-89). Reported, never refused.
 */
export async function collisionsFor(b: BookingRow, today: IsoDay): Promise<BookingCollision[]> {
  if (!BLOCKING_STATUSES.includes(b.status)) return [];
  const productIds = [...new Set(b.lines.map((l) => String(l.productId)))];
  const lines = b.lines.map((l): WindowLine => ({ productId: String(l.productId), qty: l.qty, blockedFrom: dateToDay(l.blockedFrom), blockedUntil: dateToDay(l.blockedUntil), endDate: dateToDay(l.endDate), bufferDays: l.bufferDays }));
  const [products, { windows }] = await Promise.all([
    Product.find({ _id: { $in: productIds } }, { name: 1, usableQty: 1 }).lean<{ _id: Types.ObjectId; name: string; usableQty: number }[]>(),
    loadBlockingBookings(productIds, minDay(lines.map((l) => l.blockedFrom)), today),
  ]);
  const found: { productId: string; productName: string; bookingId: string; day: IsoDay }[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const p = products.find((x) => String(x._id) === line.productId);
    if (!p) continue;
    const mine = effectiveWindow(line, b.status, today);
    for (const other of windows) {
      if (other.id === String(b._id) || seen.has(other.id)) continue;
      const theirs = other.lines.find((l) => l.productId === line.productId && l.blockedFrom > line.blockedFrom);
      if (!theirs) continue;
      const w = effectiveWindow(theirs, other.status, today);
      const from = w.blockedFrom > mine.blockedFrom ? w.blockedFrom : mine.blockedFrom;
      const until = w.blockedUntil < mine.blockedUntil ? w.blockedUntil : mine.blockedUntil;
      if (from > until) continue;
      for (let day = from < today ? today : from; day <= until; day = addDays(day, 1)) {
        if (usedOn(line.productId, windows, day, today) > p.usableQty) {
          seen.add(other.id);
          found.push({ productId: line.productId, productName: p.name, bookingId: other.id, day });
          break;
        }
      }
    }
  }
  if (!found.length) return [];
  const rows = await Booking.find({ _id: { $in: found.map((f) => f.bookingId) } }).lean<BookingRow[]>();
  const summaries = new Map((await summarizeBookings(rows, today)).map((s) => [s.id, s]));
  return found.flatMap((f) => {
    const booking = summaries.get(f.bookingId);
    return booking ? [{ productId: f.productId, productName: f.productName, booking, day: f.day }] : [];
  });
}

/* ---------- detail ---------- */

function auditDto(a: { at: Date; actorType: string; actorId?: Types.ObjectId | null; action: string; entity: string; entityId?: string | null; before?: unknown; after?: unknown; reason?: string | null }, by: NameOf): AuditDTO {
  const type = a.actorType === 'user' ? 'user' : a.actorType === 'device' ? 'device' : 'system';
  const who = type === 'user' ? by(a.actorId) : type === 'device' ? { id: String(a.actorId ?? ''), name: 'Kiosk' } : { id: 'system', name: 'Automatic' };
  return { at: a.at.toISOString(), actor: { type, ...who }, action: a.action, entity: a.entity, entityId: a.entityId ?? '', ...(a.before !== undefined ? { before: a.before } : {}), ...(a.after !== undefined ? { after: a.after } : {}), ...(a.reason ? { reason: a.reason } : {}) };
}

export async function loadBookingRow(id: string, session?: ClientSession): Promise<FullBookingRow> {
  const b = await Booking.findById(id).session(session ?? null).lean<FullBookingRow>();
  if (!b) throw failures.notFound('That booking');
  return b;
}

/**
 * GET /api/bookings/[id], and what every booking action answers with. `receiptId` adds the
 * receipt this action issued (D-192).
 */
export async function bookingDetail(id: string, opts: { receiptId?: Types.ObjectId } = {}): Promise<BookingDetailResponse> {
  const b = await loadBookingRow(id);
  const [today, ledger, receipts, returns, customers] = await Promise.all([
    storeToday(),
    loadOrderLedger([b.orderId]),
    Receipt.find({ bookingId: b._id }).sort({ at: 1, _id: 1 }).lean<ReceiptRow[]>(),
    ReturnRecord.find({ bookingId: b._id }).sort({ returnedAt: 1, lineIndex: 1 }).lean<ReturnDocRow[]>(),
    customersById([b.customerId]),
  ]);
  const payments = await Payment.find({ bookingId: b._id }).sort({ at: 1, _id: 1 }).lean<PaymentDocRow[]>();
  const audit = await AuditLog.find({ $or: [{ entity: 'booking', entityId: id }, { entity: 'payment', entityId: { $in: payments.map((p) => String(p._id)) } }] })
    .sort({ at: 1, _id: 1 })
    .limit(500)
    .lean<Parameters<typeof auditDto>[0][]>();
  const by = await userNames([
    ...payments.map((p) => p.takenBy),
    ...receipts.map((r) => r.takenBy),
    ...returns.map((r) => r.processedBy),
    ...(b.extensions ?? []).map((e) => e.by),
    b.pickup?.by,
    b.cancellation?.by,
    ...audit.map((a) => a.actorId),
  ]);

  // Ledger read again with the stored booking (the order ledger already holds it).
  const money = moneyBook(ledger);
  const t = money.booking(ledger.bookings.find((x) => String(x._id) === id) ?? b);
  const receiptNumber = new Map(receipts.map((r) => [String(r._id), r.number]));
  const paymentDtos = payments.map((p) => paymentDto(p, by, p.receiptId ? receiptNumber.get(String(p.receiptId)) : undefined));
  const receiptDtos: ReceiptDTO[] = receipts.map((r) => {
    const ps = paymentDtos.filter((_, i) => String(payments[i]!.receiptId ?? '') === String(r._id));
    return { id: String(r._id), number: r.number, bookingId: id, bookingNumber: b.bookingNumber, at: r.at.toISOString(), takenBy: by(r.takenBy), payments: ps, total: ps.reduce((n, p) => n + p.amount, 0) };
  });
  const returnDtos: ReturnRecordDTO[] = await Promise.all(
    returns.map(async (r) => ({
      lineIndex: r.lineIndex,
      returnedAt: r.returnedAt.toISOString(),
      returnDate: dateToDay(r.returnDate),
      condition: r.condition,
      ...(r.damageNotes ? { damageNotes: r.damageNotes } : {}),
      photos: await photoUrls(r.photoKeys),
      lateDays: r.lateDays,
      lateFee: r.lateFee,
      damageCharge: r.damageCharge,
      depositRefunded: r.depositRefunded,
      processedBy: by(r.processedBy),
    }))
  );
  const customer = customers.get(String(b.customerId)) ?? { id: String(b.customerId), name: UNKNOWN_CUSTOMER };
  const receipt = opts.receiptId ? receiptDtos.find((r) => r.id === String(opts.receiptId)) : undefined;
  return {
    booking: bookingDto(b, t, customer, by, await photoUrls(b.pickup?.photoKeys)),
    payments: paymentDtos,
    receipts: receiptDtos,
    ...(receipt ? { receipt } : {}),
    returns: returnDtos,
    audit: audit.map((a) => auditDto(a, by)),
    collisions: await collisionsFor(b, today),
  };
}

/* ---------- booking list and counts ---------- */

const NOT_MERGED = { mergedInto: { $exists: false } };

/** `q`: a booking number (any part), a customer by name or whole phone/email (B4 search), or a receipt number. */
async function bookingSearch(q: string): Promise<QueryFilter<BookingRow>> {
  const [customers, receipts] = await Promise.all([
    Customer.find({ ...NOT_MERGED, ...searchFilter(q) }, { _id: 1 }).limit(500).lean<{ _id: Types.ObjectId }[]>(),
    Receipt.find({ number: q.toUpperCase() }, { bookingId: 1 }).lean<{ bookingId: Types.ObjectId }[]>(),
  ]);
  const or: QueryFilter<BookingRow>[] = [{ bookingNumber: { $regex: escapeRegex(q), $options: 'i' } }];
  if (customers.length) or.push({ customerId: { $in: customers.map((c) => c._id) } });
  if (receipts.length) or.push({ _id: { $in: receipts.map((r) => r.bookingId) } });
  return { $or: or };
}

/** Everything the list and the tab counts share (not status, period or page). */
async function bookingFilter(q: BookingCountsParams, today: IsoDay): Promise<QueryFilter<BookingRow>> {
  const and: QueryFilter<BookingRow>[] = [];
  if (q.productId) and.push({ 'lines.productId': new mongoose.Types.ObjectId(q.productId) });
  if (q.customerId) and.push({ customerId: new mongoose.Types.ObjectId(q.customerId) });
  if (q.orderId) and.push({ orderId: new mongoose.Types.ObjectId(q.orderId) });
  // Overlap with [from, to]: the latest end on or after `from`, the earliest start on or before `to`.
  if (q.from) and.push({ 'lines.endDate': { $gte: dayToDate(q.from) } });
  if (q.to) and.push({ 'lines.startDate': { $lte: dayToDate(q.to) } });
  const t = dayToDate(today);
  if (q.due === 'pickup_today') and.push({ status: 'reserved', 'lines.startDate': t }, { lines: { $not: { $elemMatch: { startDate: { $lt: t } } } } });
  // Due back today: the latest end among the lines still out is today.
  if (q.due === 'return_today') and.push({ status: 'picked_up', lines: { $elemMatch: { returnedAt: null, endDate: t } } }, { lines: { $not: { $elemMatch: { returnedAt: null, endDate: { $gt: t } } } } });
  if (q.due === 'overdue') and.push({ status: 'picked_up' }, { lines: { $not: { $elemMatch: { returnedAt: null, endDate: { $gte: t } } } } });
  if (q.q) and.push(await bookingSearch(q.q));
  return and.length ? { $and: and } : {};
}

/** GET /api/bookings: newest first; `period=current` soonest start first (D-105). */
export async function listBookings(q: BookingListParams): Promise<Paged<BookingSummary>> {
  const today = await storeToday();
  const where = await bookingFilter(q, today);
  if (q.status) where.status = q.status;
  else if (q.period) where.status = { $in: q.period === 'current' ? (['reserved', 'picked_up', 'returned'] as const) : (['completed', 'cancelled'] as const) };
  // An ascending sort on an array field orders by its smallest element: the booking's first start.
  const sort: Record<string, 1 | -1> = q.period === 'current' ? { 'lines.startDate': 1, _id: 1 } : { createdAt: -1, _id: -1 };
  const [rows, total] = await Promise.all([
    Booking.find(where)
      .sort(sort)
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize)
      .lean<BookingRow[]>(),
    // Unfiltered: the collection's own count instead of reading every booking (docs/performance).
    Object.keys(where).length ? Booking.countDocuments(where) : Booking.estimatedDocumentCount(),
  ]);
  return { items: await summarizeBookings(rows, today), page: q.page, pageSize: q.pageSize, total };
}

/** GET /api/bookings/counts (D-157): one count per status tab for the same filters. */
export async function bookingCounts(q: BookingCountsParams): Promise<BookingCounts> {
  const today = await storeToday();
  const where = await bookingFilter(q, today);
  // Unfiltered (the list's first view): one index count per status instead of grouping every booking (docs/performance).
  const rows = Object.keys(where).length
    ? await Booking.aggregate<{ _id: string; n: number }>([{ $match: where }, { $group: { _id: '$status', n: { $sum: 1 } } }])
    : await Promise.all(STORED_BOOKING_STATUSES.map(async (status) => ({ _id: status as string, n: await Booking.countDocuments({ status }) })));
  const counts: BookingCounts = { all: 0, reserved: 0, picked_up: 0, returned: 0, completed: 0, cancelled: 0 };
  for (const r of rows) {
    if (!(STORED_BOOKING_STATUSES as readonly string[]).includes(r._id)) continue;
    counts[r._id as keyof BookingCounts] += r.n;
    counts.all += r.n;
  }
  return counts;
}

/* ---------- orders ---------- */

/** OrderDTO from the stored order and its ledger (snapshotted totals; paid and balance from payments). */
export async function orderDto(orderId: Id): Promise<OrderDTO> {
  const ledger = await loadOrderLedger([orderId]);
  const o = ledger.orders[0] as FullOrderRow | undefined;
  if (!o) throw failures.notFound('That bill');
  const t = moneyBook(ledger).order(o);
  const [customers, by] = await Promise.all([customersById(o.customerId ? [o.customerId] : []), userNames([o.createdBy, o.salesStaffId])]);
  const customer = o.customerId ? customers.get(String(o.customerId)) : undefined;
  return {
    id: String(o._id),
    kind: o.kind,
    number: o.number,
    status: o.status,
    ...(customer ? { customer } : {}),
    saleLines: o.saleLines.map((l) => ({ productId: String(l.productId), name: l.nameSnapshot, qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, tax: l.tax })),
    bookingIds: o.bookingIds.map(String),
    totals: { subtotal: o.totals.subtotal, discount: o.totals.discount, tax: o.totals.tax, total: o.totals.total, depositDue: o.totals.depositDue },
    paid: t.paid,
    balanceDue: t.balanceDue,
    depositHeld: t.depositHeld,
    createdBy: by(o.createdBy),
    ...(o.salesStaffId ? { salesStaff: by(o.salesStaffId) } : {}),
    createdAt: o.createdAt.toISOString(),
  };
}

/** Payments of an order, oldest first, with their receipt numbers. */
export async function orderPayments(orderId: Id): Promise<PaymentDTO[]> {
  const payments = await Payment.find({ orderId }).sort({ at: 1, _id: 1 }).lean<PaymentDocRow[]>();
  const receiptIds = [...new Set(payments.map((p) => p.receiptId).filter(Boolean).map(String))];
  const [receipts, by] = await Promise.all([
    receiptIds.length ? Receipt.find({ _id: { $in: receiptIds } }, { number: 1 }).lean<{ _id: Types.ObjectId; number: string }[]>() : Promise.resolve([]),
    userNames(payments.map((p) => p.takenBy)),
  ]);
  const numbers = new Map(receipts.map((r) => [String(r._id), r.number]));
  return payments.map((p) => paymentDto(p, by, p.receiptId ? numbers.get(String(p.receiptId)) : undefined));
}

/** GET /api/orders/[id]: the order, its payments and its bookings. */
export async function getOrder(id: string): Promise<{ order: OrderDTO; payments: PaymentDTO[]; bookings: BookingSummary[] }> {
  const order = await orderDto(id);
  const [payments, rows, today] = await Promise.all([orderPayments(id), Booking.find({ orderId: id }).lean<BookingRow[]>(), storeToday()]);
  return { order, payments, bookings: await summarizeBookings(rows, today) };
}

/** GET /api/orders: newest first; `q` = invoice or booking number, customer, or receipt number (D-76, D-192). */
export async function listOrders(q: OrderListParams): Promise<Paged<OrderSummary>> {
  const and: QueryFilter<OrderRow>[] = [];
  if (q.from || q.to) {
    const { timezone } = await getStoreSettings();
    and.push({ createdAt: { ...(q.from ? { $gte: storeDayStart(q.from, timezone) } : {}), ...(q.to ? { $lt: storeDayStart(addDays(q.to, 1), timezone) } : {}) } });
  }
  if (q.createdBy) and.push({ createdBy: new mongoose.Types.ObjectId(q.createdBy) });
  if (q.status) and.push({ status: q.status });
  if (q.kind) and.push({ kind: q.kind });
  if (q.q) {
    const [customers, receipts] = await Promise.all([
      Customer.find({ ...NOT_MERGED, ...searchFilter(q.q) }, { _id: 1 }).limit(500).lean<{ _id: Types.ObjectId }[]>(),
      Receipt.find({ number: q.q.toUpperCase() }, { orderId: 1 }).lean<{ orderId: Types.ObjectId }[]>(),
    ]);
    const or: QueryFilter<OrderRow>[] = [{ number: { $regex: escapeRegex(q.q), $options: 'i' } }];
    if (customers.length) or.push({ customerId: { $in: customers.map((c) => c._id) } });
    if (receipts.length) or.push({ _id: { $in: receipts.map((r) => r.orderId) } });
    and.push({ $or: or });
  }
  const where = and.length ? { $and: and } : {};
  const [rows, total] = await Promise.all([
    Order.find(where)
      .sort({ createdAt: -1, _id: -1 })
      .skip((q.page - 1) * q.pageSize)
      .limit(q.pageSize)
      .lean<OrderRow[]>(),
    Object.keys(where).length ? Order.countDocuments(where) : Order.estimatedDocumentCount(),
  ]);
  const ledger = await loadOrderLedger(rows.map((o) => o._id));
  const money = moneyBook(ledger);
  const customers = await customersById(rows.flatMap((o) => (o.customerId ? [o.customerId] : [])));
  return { items: rows.map((o) => orderSummary(o, money, o.customerId ? customers.get(String(o.customerId))?.name : undefined)), page: q.page, pageSize: q.pageSize, total };
}
