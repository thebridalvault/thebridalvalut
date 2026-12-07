import 'server-only';
import type { ClientSession, Types } from 'mongoose';
import { DEPOSIT_OFFSET_METHOD } from '@/lib/booking-constants';
import type { BookingStatus } from '@/lib/constants';
import { dateToDay, diffDays, type IsoDay } from '@/lib/dates';
import { bookingFees, rentalLineAmounts, saleLineAmounts } from '@/lib/invoice';
import { invoiceTotals } from '@/lib/billing';
import type { LedgerEntry } from '@/lib/money';
import { Booking } from '@/models/Booking';
import { Order } from '@/models/Order';
import { Payment } from '@/models/Payment';
import { ReturnRecord } from '@/models/ReturnRecord';
import type { BookingLineDTO, BookingSummary, OrderDTO, OrderKind, OrderStatus, OrderSummary } from '@/services/types';

/*
 * Booking and order money from the stored rows, with the one invoice function (D-198) the screens
 * use (invoiceTotals), so a balance reads the same on every screen and document. B4 needs it for the customer list and profile; the
 * B5 handlers reuse it.
 */

type Id = Types.ObjectId | string;

export interface BookingRow {
  _id: Id;
  bookingNumber: string;
  orderId: Id;
  customerId: Id;
  status: Exclude<BookingStatus, 'draft'>;
  lines: {
    productId: Id;
    nameSnapshot: string;
    qty: number;
    unitPrice: number;
    depositAmount: number;
    bufferDays: number;
    priceUnit: 'per_rental' | 'per_day';
    rentalDays: number;
    lineTotal: number;
    startDate: Date;
    endDate: Date;
    blockedFrom: Date;
    blockedUntil: Date;
    returnedAt?: Date | null;
    condition?: BookingLineDTO['condition'] | null;
  }[];
  extensions?: { fromEnd?: Date | null; toEnd?: Date | null; at?: Date | null; fee: number; by?: Id | null }[];
  pickup?: { at?: Date | null } | null;
  createdAt: Date;
}

export interface OrderRow {
  _id: Id;
  kind: OrderKind;
  number: string;
  customerId?: Id | null;
  status: OrderStatus;
  saleLines: { productId: Id; nameSnapshot: string; qty: number; unitPrice: number; discount: number; tax: number }[];
  bookingIds: Id[];
  totals: OrderDTO['totals'];
  createdAt: Date;
}

export interface PaymentRow extends LedgerEntry {
  orderId: Id;
  bookingId?: Id | null;
}

export interface ReturnRow {
  bookingId: Id;
  lineIndex: number;
  returnDate: Date;
  lateDays: number;
  lateFee: number;
  damageCharge: number;
}

export interface Ledger {
  bookings: BookingRow[];
  orders: OrderRow[];
  payments: PaymentRow[];
  returns: ReturnRow[];
}

const group = <T>(rows: T[], key: (r: T) => Id | null | undefined) => {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (k === null || k === undefined) continue;
    const list = out.get(String(k));
    if (list) list.push(r);
    else out.set(String(k), [r]);
  }
  return out;
};

/** Every booking and order of these customers, with the payments and return records behind them. */
export async function loadLedger(customerIds: Id[]): Promise<Ledger> {
  if (!customerIds.length) return { bookings: [], orders: [], payments: [], returns: [] };
  const [bookings, orders] = await Promise.all([
    Booking.find({ customerId: { $in: customerIds } }).lean<BookingRow[]>(),
    Order.find({ customerId: { $in: customerIds } }).lean<OrderRow[]>(),
  ]);
  // A booking's order normally has the same customer; load any that doesn't, so totals stay right.
  const known = new Set(orders.map((o) => String(o._id)));
  const missing = [...new Set(bookings.map((b) => String(b.orderId)))].filter((id) => !known.has(id));
  if (missing.length) orders.push(...(await Order.find({ _id: { $in: missing } }).lean<OrderRow[]>()));
  const [payments, returns] = await Promise.all([
    Payment.find({ orderId: { $in: orders.map((o) => o._id) } }, { orderId: 1, bookingId: 1, kind: 1, direction: 1, amount: 1, method: 1 }).lean<PaymentRow[]>(),
    bookings.length ? ReturnRecord.find({ bookingId: { $in: bookings.map((b) => b._id) } }).lean<ReturnRow[]>() : Promise.resolve([] as ReturnRow[]),
  ]);
  return { bookings, orders, payments, returns };
}

/** Every order named, with its bookings, payments and return records (B5: one order's money, read inside a transaction). */
export async function loadOrderLedger(orderIds: Id[], opts: { session?: ClientSession } = {}): Promise<Ledger> {
  if (!orderIds.length) return { bookings: [], orders: [], payments: [], returns: [] };
  const session = opts.session ?? null;
  const [orders, bookings, payments] = await Promise.all([
    Order.find({ _id: { $in: orderIds } }).session(session).lean<OrderRow[]>(),
    Booking.find({ orderId: { $in: orderIds } }).session(session).lean<BookingRow[]>(),
    Payment.find({ orderId: { $in: orderIds } }, { orderId: 1, bookingId: 1, kind: 1, direction: 1, amount: 1, method: 1 }).session(session).lean<PaymentRow[]>(),
  ]);
  const returns = bookings.length ? await ReturnRecord.find({ bookingId: { $in: bookings.map((b) => b._id) } }).session(session).lean<ReturnRow[]>() : [];
  return { bookings, orders, payments, returns };
}

export function lineDto(l: BookingRow['lines'][number]): BookingLineDTO {
  return {
    productId: String(l.productId),
    name: l.nameSnapshot,
    qty: l.qty,
    unitPrice: l.unitPrice,
    depositAmount: l.depositAmount,
    bufferDays: l.bufferDays,
    startDate: dateToDay(l.startDate),
    endDate: dateToDay(l.endDate),
    blockedFrom: dateToDay(l.blockedFrom),
    blockedUntil: dateToDay(l.blockedUntil),
    ...(l.returnedAt ? { returnedAt: l.returnedAt.toISOString() } : {}),
    priceUnit: l.priceUnit,
    rentalDays: l.rentalDays,
    lineTotal: l.lineTotal,
    ...(l.condition ? { condition: l.condition, outcome: l.condition === 'good' ? 'ok' : l.condition === 'lost' ? 'lost' : 'damaged' } : {}),
  };
}

/** Booking and order money for one ledger, computed once per row. */
export function moneyBook(ledger: Ledger) {
  const paymentsByBooking = group(ledger.payments, (p) => p.bookingId);
  const paymentsByOrder = group(ledger.payments, (p) => p.orderId);
  const returnsByBooking = group(ledger.returns, (r) => r.bookingId);
  const orderById = new Map(ledger.orders.map((o) => [String(o._id), o]));
  const bookingById = new Map(ledger.bookings.map((b) => [String(b._id), b]));

  const fees = (b: BookingRow) =>
    bookingFees(
      {
        lines: b.lines.map(lineDto),
        extensions: (b.extensions ?? []).map((e) => ({
          fromEnd: e.fromEnd ? dateToDay(e.fromEnd) : '',
          toEnd: e.toEnd ? dateToDay(e.toEnd) : '',
          at: e.at?.toISOString() ?? '',
          fee: e.fee,
          by: { id: String(e.by ?? ''), name: '' },
        })),
      },
      (returnsByBooking.get(String(b._id)) ?? []).map((r) => ({ lineIndex: r.lineIndex, returnDate: dateToDay(r.returnDate), lateDays: r.lateDays, lateFee: r.lateFee, damageCharge: r.damageCharge }))
    );

  const bookingCache = new Map<string, ReturnType<typeof invoiceTotals>>();
  function booking(b: BookingRow) {
    const id = String(b._id);
    let t = bookingCache.get(id);
    if (!t) {
      t = invoiceTotals({
        lines: rentalLineAmounts(b.lines.map(lineDto), orderById.get(String(b.orderId))?.totals),
        fees: fees(b),
        payments: paymentsByBooking.get(id) ?? [],
        closed: b.status === 'cancelled',
      });
      bookingCache.set(id, t);
    }
    return t;
  }

  function order(o: OrderRow) {
    const bs = o.bookingIds.map((id) => bookingById.get(String(id))).filter((b): b is BookingRow => Boolean(b));
    return invoiceTotals({
      lines: [...saleLineAmounts(o.saleLines.map((l) => ({ productId: String(l.productId), name: l.nameSnapshot, qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, tax: l.tax })), o.totals), ...bs.flatMap((b) => rentalLineAmounts(b.lines.map(lineDto), o.totals))],
      fees: bs.flatMap(fees),
      payments: paymentsByOrder.get(String(o._id)) ?? [],
      closed: o.status === 'void',
    });
  }

  /** Net money taken from these orders (D-78): sales, rentals and fees in, refunds out; deposits excluded. */
  function spend(orderIds: Set<string>) {
    return ledger.payments
      .filter((p) => orderIds.has(String(p.orderId)) && p.method !== DEPOSIT_OFFSET_METHOD && p.kind !== 'deposit' && p.kind !== 'deposit_refund')
      .reduce((n, p) => n + (p.direction === 'in' ? p.amount : -p.amount), 0);
  }

  return { booking, order, spend };
}

/** Latest end among lines still out (all lines before pickup). */
function openEnd(b: BookingRow): IsoDay {
  const open = b.lines.filter((l) => !l.returnedAt);
  const lines = open.length ? open : b.lines;
  return lines.reduce((m, l) => (dateToDay(l.endDate) > m ? dateToDay(l.endDate) : m), dateToDay(lines[0]!.endDate));
}

export function bookingSummary(b: BookingRow, money: ReturnType<typeof moneyBook>, today: IsoDay, customer: { name: string; phone?: string }): BookingSummary {
  const startDate = b.lines.reduce((m, l) => (dateToDay(l.startDate) < m ? dateToDay(l.startDate) : m), dateToDay(b.lines[0]!.startDate));
  const endDate = b.lines.reduce((m, l) => (dateToDay(l.endDate) > m ? dateToDay(l.endDate) : m), dateToDay(b.lines[0]!.endDate));
  const due = openEnd(b);
  const overdue = b.status === 'picked_up' && due < today ? diffDays(due, today) : undefined;
  const { balanceDue, depositHeld } = money.booking(b);
  return {
    id: String(b._id),
    bookingNumber: b.bookingNumber,
    customerName: customer.name,
    status: b.status,
    startDate,
    endDate,
    itemCount: b.lines.reduce((n, l) => n + l.qty, 0),
    ...(overdue ? { overdueDays: overdue } : {}),
    orderId: String(b.orderId),
    customerId: String(b.customerId),
    ...(customer.phone ? { customerPhone: customer.phone } : {}),
    firstItemName: b.lines[0]!.nameSnapshot,
    balanceDue,
    depositHeld,
    createdAt: b.createdAt.toISOString(),
  };
}

export function orderSummary(o: OrderRow, money: ReturnType<typeof moneyBook>, customerName?: string): OrderSummary {
  const t = money.order(o);
  return {
    id: String(o._id),
    kind: o.kind,
    number: o.number,
    ...(customerName ? { customerName } : {}),
    total: t.charges,
    balanceDue: t.balanceDue,
    status: o.status,
    createdAt: o.createdAt.toISOString(),
    bookingCount: o.bookingIds.length,
    ...(o.kind === 'rental' && o.bookingIds[0] ? { bookingId: String(o.bookingIds[0]) } : {}),
  };
}
