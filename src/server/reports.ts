import 'server-only';
import type { PipelineStage, Types } from 'mongoose';
import { DEPOSIT_OFFSET_METHOD } from '@/lib/booking-constants';
import { BLOCKING_STATUSES } from '@/lib/constants';
import { addDays, dateToDay, dayToDate, diffDays, eachDay, storeDayStart, type IsoDay } from '@/lib/dates';
import { lateFeeFor } from '@/lib/rental-fees';
import { byClosing, closerStats, comparePeriod, groupRows, NO_CLOSINGS, periodDays, resolveRange, utilisationBp, type CompareMode, type Period, type ReportRange, type RevenueGroup } from '@/lib/reports';
import { balancesCsv, csvFilename, itemsCsv, overdueCsv, revenueCsv, staffCsv } from '@/lib/report-csv';
import { Booking } from '@/models/Booking';
import { Category } from '@/models/Category';
import { Order } from '@/models/Order';
import { Payment } from '@/models/Payment';
import { Product } from '@/models/Product';
import { ReturnRecord } from '@/models/ReturnRecord';
import { User } from '@/models/User';
import type {
  BalancesReport,
  CategoryReportRow,
  ItemReportRow,
  ItemsReport,
  ItemsTotals,
  LateFeeTotals,
  OverdueReport,
  RevenueReport,
  RevenueRow,
  StaffReport,
  StaffReportRow,
  StaffReportTotals,
} from '@/services/types';
import type { ReportName } from '@/validators/report';
import type { BookingRow } from './booking-money';
import { summarizeBookings } from './booking-views';
import { ApiFailure } from './errors';
import { storeToday } from './product-availability';
import { getStoreSettings, type StoredSettings } from './settings';

/*
 * Reports (D-78, D-203; api-contract §3 B7). Definitions and shapes: src/services/types.ts and
 * src/lib/reports.ts. Money comes from the payments ledger and the line
 * snapshots, never from current prices:
 *   revenue    money taken: sales, rent and fees in, refunds out; deposits are held, not earned.
 *              A late fee paid from the deposit ("Deposit offset") is earned when it is applied.
 *   items      rentals starting and units sold in the period, utilisation of unit-days
 *   balances   what's still owed and deposits still held, as of today (the invoice maths, per booking)
 *   overdue    items out past their end date, late fees charged and collected in the period
 *   staff      checkouts, pickups, returns, money taken, sales closed (D-207) per person
 * Revenue, items, late fees and staff run as aggregation pipelines on indexed fields
 * (payments.at, payments.takenBy+at, orders.createdAt, bookings status+lines.startDate,
 * returnrecords); days are store days, cut with $dateToString in the store's timezone.
 */

const RENTAL_KINDS = ['rental', 'late_fee', 'damage_charge', 'extension_fee'] as const;

export type ReportQuery = ReportRange & { compare: CompareMode; group: RevenueGroup };

interface Ctx {
  settings: StoredSettings;
  today: IsoDay;
}

async function context(): Promise<Ctx> {
  const [settings, today] = await Promise.all([getStoreSettings(), storeToday()]);
  return { settings, today };
}

function periods(query: ReportQuery, today: IsoDay): { period: Period; compare: Period | null } {
  const period = resolveRange(query, today);
  if (!period) throw new ApiFailure('VALIDATION_FAILED', 'Choose a start date on or before the end date, within two years.', { issues: [{ code: 'custom', path: ['to'], message: 'Choose a start date on or before the end date, within two years.' }] });
  return { period, compare: comparePeriod(period, query.compare) };
}

/** [start of `from`, start of the day after `to`) in the store's timezone, for instants. */
const instants = (p: Period, tz: string) => ({ $gte: storeDayStart(p.from, tz), $lt: storeDayStart(addDays(p.to, 1), tz) });
const storeDayOf = (field: string, tz: string) => ({ $dateToString: { format: '%Y-%m-%d', date: field, timezone: tz } });

/* ---------- revenue ---------- */

export async function revenueByDay(p: Period, ctx: Ctx): Promise<{ rows: RevenueRow[]; totals: RevenueReport['totals'] }> {
  const tz = ctx.settings.timezone;
  const pipeline: PipelineStage[] = [
    { $match: { at: instants(p, tz), $or: [{ direction: 'in', kind: { $in: ['sale', ...RENTAL_KINDS] } }, { direction: 'out', kind: 'refund' }] } },
    {
      $project: {
        day: storeDayOf('$at', tz),
        // A refund reduces the stream it came from: a booking's refunds are rental money.
        sales: { $switch: { branches: [{ case: { $eq: ['$kind', 'sale'] }, then: '$amount' }, { case: { $and: [{ $eq: ['$kind', 'refund'] }, { $not: ['$bookingId'] }] }, then: { $multiply: ['$amount', -1] } }], default: 0 } },
        rentals: { $switch: { branches: [{ case: { $in: ['$kind', [...RENTAL_KINDS]] }, then: '$amount' }, { case: { $and: [{ $eq: ['$kind', 'refund'] }, { $ne: [{ $ifNull: ['$bookingId', null] }, null] }] }, then: { $multiply: ['$amount', -1] } }], default: 0 } },
      },
    },
    { $group: { _id: '$day', sales: { $sum: '$sales' }, rentals: { $sum: '$rentals' } } },
  ];
  const byDay = new Map((await Payment.aggregate<{ _id: IsoDay; sales: number; rentals: number }>(pipeline)).map((r) => [r._id, r]));
  const rows = eachDay(p.from, p.to).map((day) => ({ day, sales: byDay.get(day)?.sales ?? 0, rentals: byDay.get(day)?.rentals ?? 0 }));
  const sales = rows.reduce((n, r) => n + r.sales, 0);
  const rentals = rows.reduce((n, r) => n + r.rentals, 0);
  return { rows, totals: { sales, rentals, total: sales + rentals } };
}

const addRevenue = (into: RevenueRow, row: RevenueRow) => {
  into.sales += row.sales;
  into.rentals += row.rentals;
};

export async function revenueReport(query: ReportQuery, c?: Ctx): Promise<RevenueReport> {
  const ctx = c ?? (await context());
  const { period, compare } = periods(query, ctx.today);
  const grouped = async (p: Period) => {
    const r = await revenueByDay(p, ctx);
    return { from: p.from, to: p.to, rows: query.group === 'day' ? r.rows : groupRows(r.rows, query.group, addRevenue), totals: r.totals };
  };
  const [current, previous] = await Promise.all([grouped(period), compare ? grouped(compare) : null]);
  return { ...current, group: query.group, ...(previous ? { comparison: previous } : {}) };
}

/* ---------- items: rentals by product and category, utilisation, top and bottom ---------- */

interface ProductRow {
  _id: Types.ObjectId;
  name: string;
  sku: string;
  category: Types.ObjectId;
  status: ItemReportRow['status'];
  rentable: boolean;
  sellable: boolean;
  stockQty: number;
}

async function itemRows(p: Period, ctx: Ctx): Promise<ItemReportRow[]> {
  const tz = ctx.settings.timezone;
  const from = dayToDate(p.from);
  const to = dayToDate(p.to);
  const today = dayToDate(ctx.today);
  const [products, categories, rentals, sales] = await Promise.all([
    Product.find({}, { name: 1, sku: 1, category: 1, status: 1, rentable: 1, sellable: 1, stockQty: 1 }).lean<ProductRow[]>(),
    Category.find({}, { name: 1 }).lean<{ _id: Types.ObjectId; name: string }[]>(),
    Booking.aggregate<{ _id: Types.ObjectId; rentals: number; rentalRevenue: number; rentedDays: number }>([
      // Lines that start by the period's end and can still be out in it (an overdue line counts to today, D-89).
      { $match: { status: { $in: [...BLOCKING_STATUSES, 'completed'] }, 'lines.startDate': { $lte: to } } },
      { $unwind: '$lines' },
      { $replaceWith: { status: '$status', l: '$lines' } },
      {
        $set: {
          end: { $cond: [{ $and: [{ $eq: ['$status', 'picked_up'] }, { $not: ['$l.returnedAt'] }, { $lt: ['$l.endDate', today] }] }, today, '$l.endDate'] },
        },
      },
      { $set: { a: { $max: ['$l.startDate', from] }, b: { $min: ['$end', to] }, starts: { $and: [{ $gte: ['$l.startDate', from] }, { $lte: ['$l.startDate', to] }] } } },
      {
        $group: {
          _id: '$l.productId',
          rentals: { $sum: { $cond: ['$starts', 1, 0] } },
          rentalRevenue: { $sum: { $cond: ['$starts', '$l.lineTotal', 0] } },
          rentedDays: { $sum: { $cond: [{ $gt: ['$a', '$b'] }, 0, { $multiply: [{ $add: [{ $dateDiff: { startDate: '$a', endDate: '$b', unit: 'day' } }, 1] }, '$l.qty'] }] } },
        },
      },
    ]),
    Order.aggregate<{ _id: Types.ObjectId; unitsSold: number; saleRevenue: number }>([
      { $match: { kind: 'sale', status: { $ne: 'void' }, createdAt: instants(p, tz) } },
      // Tax added on top when total ≠ subtotal − discount (src/lib/invoice.ts taxIncludedIn).
      { $set: { added: { $and: [{ $gt: ['$totals.tax', 0] }, { $ne: ['$totals.total', { $subtract: ['$totals.subtotal', '$totals.discount'] }] }] } } },
      { $unwind: '$saleLines' },
      {
        $group: {
          _id: '$saleLines.productId',
          unitsSold: { $sum: '$saleLines.qty' },
          saleRevenue: { $sum: { $add: [{ $subtract: [{ $multiply: ['$saleLines.unitPrice', '$saleLines.qty'] }, '$saleLines.discount'] }, { $cond: ['$added', '$saleLines.tax', 0] }] } },
        },
      },
    ]),
  ]);
  const days = periodDays(p);
  const categoryName = new Map(categories.map((c) => [String(c._id), c.name]));
  const rented = new Map(rentals.map((r) => [String(r._id), r]));
  const sold = new Map(sales.map((r) => [String(r._id), r]));
  return products
    .map((x): ItemReportRow => {
      const id = String(x._id);
      const r = rented.get(id);
      const s = sold.get(id);
      const availableDays = x.rentable ? Math.max(0, x.stockQty) * days : 0;
      const rentedDays = r?.rentedDays ?? 0;
      const rentalRevenue = r?.rentalRevenue ?? 0;
      const saleRevenue = s?.saleRevenue ?? 0;
      return {
        productId: id,
        name: x.name,
        sku: x.sku,
        categoryId: String(x.category),
        categoryName: categoryName.get(String(x.category)) ?? 'Uncategorised',
        status: x.status,
        rentable: x.rentable,
        sellable: x.sellable,
        rentals: r?.rentals ?? 0,
        rentalRevenue,
        rentedDays,
        availableDays,
        utilisationBp: utilisationBp(rentedDays, availableDays),
        unitsSold: s?.unitsSold ?? 0,
        saleRevenue,
        revenue: rentalRevenue + saleRevenue,
      };
    })
    .filter((r) => r.status !== 'archived' || r.rentals > 0 || r.unitsSold > 0 || r.rentedDays > 0);
}

function itemTotals(rows: ItemReportRow[]): ItemsTotals {
  const sum = (k: 'rentals' | 'rentalRevenue' | 'unitsSold' | 'saleRevenue' | 'rentedDays' | 'availableDays') => rows.reduce((n, r) => n + r[k], 0);
  return { rentals: sum('rentals'), rentalRevenue: sum('rentalRevenue'), unitsSold: sum('unitsSold'), saleRevenue: sum('saleRevenue'), utilisationBp: utilisationBp(sum('rentedDays'), sum('availableDays')) };
}

function categoryRows(rows: ItemReportRow[]): CategoryReportRow[] {
  const by = new Map<string, CategoryReportRow>();
  for (const r of rows) {
    const c = by.get(r.categoryId) ?? { categoryId: r.categoryId, name: r.categoryName, products: 0, rentals: 0, rentalRevenue: 0, rentedDays: 0, availableDays: 0, utilisationBp: 0, unitsSold: 0, saleRevenue: 0 };
    c.products += 1;
    c.rentals += r.rentals;
    c.rentalRevenue += r.rentalRevenue;
    c.rentedDays += r.rentedDays;
    c.availableDays += r.availableDays;
    c.unitsSold += r.unitsSold;
    c.saleRevenue += r.saleRevenue;
    by.set(r.categoryId, c);
  }
  return [...by.values()]
    .map((c) => ({ ...c, utilisationBp: utilisationBp(c.rentedDays, c.availableDays) }))
    .sort((a, b) => b.rentalRevenue + b.saleRevenue - (a.rentalRevenue + a.saleRevenue) || a.name.localeCompare(b.name));
}

export async function itemsReport(query: ReportQuery, c?: Ctx): Promise<ItemsReport> {
  const ctx = c ?? (await context());
  const { period, compare } = periods(query, ctx.today);
  const [current, previous] = await Promise.all([itemRows(period, ctx), compare ? itemRows(compare, ctx) : null]);
  // Top items first; the screen reads the bottom of the list as the slowest movers.
  const rows = current.sort((a, b) => b.revenue - a.revenue || b.utilisationBp - a.utilisationBp || a.name.localeCompare(b.name));
  return { ...period, rows, categories: categoryRows(rows), totals: itemTotals(rows), ...(compare && previous ? { comparison: { ...compare, totals: itemTotals(previous) } } : {}) };
}

/* ---------- balances and deposits, as of today ---------- */

/**
 * Bookings that can owe money or hold a deposit: unpaid or part-paid orders, bookings not yet
 * finished, and any booking whose deposit ledger nets above zero (found by aggregating payments).
 * Their balances then come from the one invoice function (booking-money.ts), as on every screen.
 */
async function openMoneyBookings(): Promise<BookingRow[]> {
  const [unpaidOrders, held] = await Promise.all([
    Order.find({ kind: 'rental', status: { $in: ['open', 'partially_paid'] } }, { _id: 1 }).lean<{ _id: Types.ObjectId }[]>(),
    Payment.aggregate<{ _id: Types.ObjectId }>([
      { $match: { bookingId: { $ne: null }, kind: { $in: ['deposit', 'deposit_refund'] } } },
      { $group: { _id: '$bookingId', net: { $sum: { $cond: [{ $eq: ['$direction', 'in'] }, '$amount', { $multiply: ['$amount', -1] }] } } } },
      { $match: { net: { $gt: 0 } } },
      { $project: { _id: 1 } },
    ]),
  ]);
  return Booking.find({
    status: { $ne: 'cancelled' },
    $or: [{ status: { $in: [...BLOCKING_STATUSES] } }, { orderId: { $in: unpaidOrders.map((o) => o._id) } }, { _id: { $in: held.map((h) => h._id) } }],
  }).lean<BookingRow[]>();
}

export async function balancesReport(c?: Ctx): Promise<BalancesReport> {
  const ctx = c ?? (await context());
  const live = await summarizeBookings(await openMoneyBookings(), ctx.today);
  const balances = live.filter((b) => b.balanceDue > 0).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const deposits = live.filter((b) => b.depositHeld > 0).sort((a, b) => a.endDate.localeCompare(b.endDate));
  return {
    asOf: ctx.today,
    balances,
    deposits,
    totals: { balanceDue: balances.reduce((n, b) => n + b.balanceDue, 0), withBalance: balances.length, depositHeld: deposits.reduce((n, b) => n + b.depositHeld, 0), withDeposit: deposits.length },
  };
}

/* ---------- overdue returns and late fees ---------- */

async function lateFeeTotals(p: Period, ctx: Ctx): Promise<LateFeeTotals> {
  const [fees, late] = await Promise.all([
    Payment.aggregate<{ collected: number; fromDeposit: number }>([
      { $match: { kind: 'late_fee', direction: 'in', at: instants(p, ctx.settings.timezone) } },
      { $group: { _id: null, collected: { $sum: '$amount' }, fromDeposit: { $sum: { $cond: [{ $eq: ['$method', DEPOSIT_OFFSET_METHOD] }, '$amount', 0] } } } },
    ]),
    ReturnRecord.aggregate<{ charged: number; lateReturns: number }>([
      { $match: { lateDays: { $gt: 0 }, returnDate: { $gte: dayToDate(p.from), $lte: dayToDate(p.to) } } },
      { $group: { _id: null, charged: { $sum: '$lateFee' }, lateReturns: { $sum: 1 } } },
    ]),
  ]);
  return { collected: fees[0]?.collected ?? 0, fromDeposit: fees[0]?.fromDeposit ?? 0, charged: late[0]?.charged ?? 0, lateReturns: late[0]?.lateReturns ?? 0 };
}

const openEnd = (b: BookingRow) => {
  const open = b.lines.filter((l) => !l.returnedAt);
  return (open.length ? open : b.lines).reduce((m, l) => (dateToDay(l.endDate) > m ? dateToDay(l.endDate) : m), '0000-01-01');
};

/** Out with the customer and every line still out is past its end date (the bookings list's "overdue", D-89). */
export async function overdueBookings(today: IsoDay): Promise<BookingRow[]> {
  const t = dayToDate(today);
  return Booking.find({ status: 'picked_up', lines: { $not: { $elemMatch: { returnedAt: null, endDate: { $gte: t } } } } }).lean<BookingRow[]>();
}

export async function overdueReport(query: ReportQuery, c?: Ctx): Promise<OverdueReport> {
  const ctx = c ?? (await context());
  const { period, compare } = periods(query, ctx.today);
  const rule = ctx.settings.rental.lateFee;
  const rows = await overdueBookings(ctx.today);
  const summaries = new Map((await summarizeBookings(rows, ctx.today)).map((s) => [s.id, s]));
  const overdue = rows
    .map((b) => {
      const due = openEnd(b);
      return {
        booking: summaries.get(String(b._id))!,
        dueDate: due,
        daysLate: diffDays(due, ctx.today),
        lateFeeSoFar: b.lines.filter((l) => !l.returnedAt).reduce((n, l) => n + lateFeeFor({ unitPrice: l.unitPrice, qty: l.qty, endDate: dateToDay(l.endDate) }, ctx.today, rule).fee, 0),
      };
    })
    .sort((a, b) => b.daysLate - a.daysLate);
  const [lateFees, previous] = await Promise.all([lateFeeTotals(period, ctx), compare ? lateFeeTotals(compare, ctx) : null]);
  return { ...period, today: ctx.today, overdue, lateFees, ...(compare && previous ? { comparison: { ...compare, lateFees: previous } } : {}) };
}

/* ---------- staff performance ---------- */

interface StaffFigures {
  rows: Map<string, StaffReportRow>;
  unassignedOrders: number;
  unassignedValue: number;
}

async function staffRows(p: Period, ctx: Ctx, users: { _id: Types.ObjectId; name: string; role: 'admin' | 'staff'; status: StaffReportRow['status'] }[]): Promise<StaffFigures> {
  const tz = ctx.settings.timezone;
  const window = instants(p, tz);
  const [orders, pickups, returns, taken] = await Promise.all([
    Order.find({ status: { $ne: 'void' }, createdAt: window }, { kind: 1, createdBy: 1, salesStaffId: 1, 'totals.total': 1 }).lean<{ kind: 'sale' | 'rental'; createdBy: Types.ObjectId; salesStaffId?: Types.ObjectId; totals: { total: number } }[]>(),
    Booking.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { 'pickup.at': window } }, { $group: { _id: '$pickup.by', n: { $sum: 1 } } }]),
    ReturnRecord.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { returnedAt: window } }, { $group: { _id: '$processedBy', n: { $sum: 1 } } }]),
    Payment.aggregate<{ _id: Types.ObjectId; n: number }>([
      { $match: { at: window, method: { $ne: DEPOSIT_OFFSET_METHOD }, $or: [{ direction: 'in', kind: { $ne: 'deposit' } }, { direction: 'out', kind: 'refund' }] } },
      { $group: { _id: '$takenBy', n: { $sum: { $cond: [{ $eq: ['$direction', 'in'] }, '$amount', { $multiply: ['$amount', -1] }] } } } },
    ]),
  ]);
  const rows = new Map<string, StaffReportRow>(users.map((u) => [String(u._id), { userId: String(u._id), name: u.name, role: u.role, status: u.status, saleOrders: 0, rentalOrders: 0, ordersHandled: 0, pickups: 0, returns: 0, takenIn: 0, ...NO_CLOSINGS }]));
  for (const o of orders) {
    const r = rows.get(String(o.createdBy));
    if (!r) continue;
    if (o.kind === 'sale') r.saleOrders += 1;
    else r.rentalOrders += 1;
    r.ordersHandled += 1;
  }
  // D-207: sales closed, by the "Closed by" picked at checkout (never the cashier); value = the checkout total.
  const closed = closerStats(orders.map((o) => ({ salesStaffId: o.salesStaffId ? String(o.salesStaffId) : undefined, kind: o.kind, value: o.totals.total })));
  for (const [id, f] of closed.byStaff) {
    const r = rows.get(id);
    if (r) Object.assign(r, f);
  }
  for (const x of pickups) {
    const r = rows.get(String(x._id));
    if (r) r.pickups += x.n;
  }
  for (const x of returns) {
    const r = rows.get(String(x._id));
    if (r) r.returns += x.n;
  }
  for (const x of taken) {
    const r = rows.get(String(x._id));
    if (r) r.takenIn += x.n;
  }
  return { rows, unassignedOrders: closed.unassignedOrders, unassignedValue: closed.unassignedValue };
}

function staffTotals({ rows, unassignedOrders, unassignedValue }: { rows: Iterable<StaffReportRow>; unassignedOrders: number; unassignedValue: number }): StaffReportTotals {
  const list = [...rows];
  const sum = (k: 'ordersHandled' | 'pickups' | 'returns' | 'takenIn' | 'closedOrders' | 'closedValue') => list.reduce((n, r) => n + r[k], 0);
  return { ordersHandled: sum('ordersHandled'), pickups: sum('pickups'), returns: sum('returns'), takenIn: sum('takenIn'), closedOrders: sum('closedOrders'), closedValue: sum('closedValue'), unassignedOrders, unassignedValue };
}

export async function staffReport(query: ReportQuery, c?: Ctx): Promise<StaffReport> {
  const ctx = c ?? (await context());
  const { period, compare } = periods(query, ctx.today);
  // Deleted accounts keep their name for history (D-321), so their past work still shows.
  const users = await User.find({}, { name: 1, role: 1, status: 1 }).lean<{ _id: Types.ObjectId; name: string; role: 'admin' | 'staff'; status: StaffReportRow['status'] }[]>();
  const [current, previous] = await Promise.all([staffRows(period, ctx, users), compare ? staffRows(compare, ctx, users) : null]);
  const active = (r: StaffReportRow | undefined) => Boolean(r && (r.ordersHandled + r.pickups + r.returns + r.closedOrders > 0 || r.takenIn !== 0));
  const rows = [...current.rows.values()]
    .map((r) => {
      const before = previous?.rows.get(r.userId);
      return previous ? { ...r, previousOrders: before?.ordersHandled ?? 0, previousClosedValue: before?.closedValue ?? 0 } : r;
    })
    .filter((r) => r.status === 'active' || active(r) || active(previous?.rows.get(r.userId)))
    .sort((a, b) => byClosing(a, b) || b.ordersHandled - a.ordersHandled || b.takenIn - a.takenIn || a.name.localeCompare(b.name));
  return { ...period, rows, totals: staffTotals({ ...current, rows }), ...(compare && previous ? { comparison: { ...compare, totals: staffTotals({ ...previous, rows: previous.rows.values() }) } } : {}) };
}

/* ---------- dispatch and CSV ---------- */

export async function runReport(name: ReportName, query: ReportQuery) {
  const ctx = await context();
  switch (name) {
    case 'revenue':
      return revenueReport(query, ctx);
    case 'items':
      return itemsReport(query, ctx);
    case 'balances':
      return balancesReport(ctx);
    case 'overdue':
      return overdueReport(query, ctx);
    case 'staff':
      return staffReport(query, ctx);
  }
}

/** `text/csv` (UTF-8 with BOM, CRLF) through src/lib/report-csv.ts, which guards against formula injection. */
export async function reportCsv(name: ReportName, query: ReportQuery): Promise<{ filename: string; text: string; rows: number }> {
  const ctx = await context();
  const m = { currency: ctx.settings.currency, minorDigits: ctx.settings.currencyMinorDigits };
  switch (name) {
    case 'revenue': {
      const r = await revenueReport(query, ctx);
      return { filename: csvFilename('revenue', r.from, r.to), text: revenueCsv(r, m), rows: r.rows.length };
    }
    case 'items': {
      const r = await itemsReport(query, ctx);
      return { filename: csvFilename('items', r.from, r.to), text: itemsCsv(r, m), rows: r.rows.length };
    }
    case 'balances': {
      const r = await balancesReport(ctx);
      return { filename: csvFilename('balances', r.asOf, r.asOf), text: balancesCsv(r, m), rows: r.balances.length + r.deposits.length };
    }
    case 'overdue': {
      const r = await overdueReport(query, ctx);
      return { filename: csvFilename('overdue', r.today, r.today), text: overdueCsv(r, m), rows: r.overdue.length };
    }
    case 'staff': {
      const r = await staffReport(query, ctx);
      return { filename: csvFilename('staff', r.from, r.to), text: staffCsv(r, m), rows: r.rows.length };
    }
  }
}

