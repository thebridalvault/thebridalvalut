import 'server-only';
import type { Types } from 'mongoose';
import { freeByDay } from '@/lib/availability';
import { addDays, dateToDay, dayToDate, diffDays, storeDayStart, toStoreDay, type IsoDay } from '@/lib/dates';
import { Booking } from '@/models/Booking';
import { Product } from '@/models/Product';
import type { BookingSummary, DashboardAlert, DashboardDTO, ScheduleItem } from '@/services/types';
import type { BookingRow } from './booking-money';
import { collisionsFor, summarizeBookings } from './booking-views';
import { loadBlockingBookings, storeToday } from './product-availability';
import { balancesReport, overdueBookings, revenueByDay } from './reports';
import { getStoreSettings } from './settings';

/*
 * GET /api/dashboard (AD-01, D-77, D-89). Money KPIs (revenue today, deposits held) only with `dashboard:read_money` (OQ-18):
 * the handler passes `money: false` for Staff and the fields are left out, not zeroed.
 */

/** Look this far ahead for "no availability" alerts. */
const HORIZON_DAYS = 30;
/** And this far for when a fully booked product frees up. */
const FREE_FROM_DAYS = 120;

const weekStart = (day: IsoDay) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

interface Row extends BookingRow {
  pickup?: { at?: Date | null } | null;
}

/** The day the last line came back (a booking's own "returned" day). */
const returnedDay = (b: Row, tz: string) => {
  const at = b.lines.reduce<Date | null>((m, l) => (l.returnedAt && (!m || l.returnedAt > m) ? l.returnedAt : m), null);
  return at ? toStoreDay(at, tz) : undefined;
};

export async function getDashboard(opts: { money: boolean }): Promise<DashboardDTO> {
  const [settings, today] = await Promise.all([getStoreSettings(), storeToday()]);
  const tz = settings.timezone;
  const tomorrow = addDays(today, 1);
  const days = [dayToDate(today), dayToDate(tomorrow)];
  const thisWeek = weekStart(today);
  const lastWeek = addDays(thisWeek, -7);
  const lastWeekSameDay = addDays(lastWeek, diffDays(thisWeek, today));

  // Independent reads run together (docs/performance): the booking lists, the money KPIs and the fully booked products.
  const [[scheduled, out, cleaning, overdue, newThisWeek, newLastWeek, open], money, fullyBooked] = await Promise.all([
    Promise.all([
      Booking.find({ status: { $ne: 'cancelled' }, $or: [{ 'lines.startDate': { $in: days } }, { 'lines.endDate': { $in: days } }] }).lean<Row[]>(),
      Booking.find({ status: 'picked_up' }, { lines: 1 }).lean<Pick<BookingRow, 'lines'>[]>(),
      Booking.find({ status: 'returned', 'lines.blockedUntil': { $gte: dayToDate(today) } }, { lines: 1 }).lean<Pick<BookingRow, 'lines'>[]>(),
      overdueBookings(today),
      Booking.countDocuments({ createdAt: { $gte: storeDayStart(thisWeek, tz), $lt: storeDayStart(tomorrow, tz) } }),
      Booking.countDocuments({ createdAt: { $gte: storeDayStart(lastWeek, tz), $lt: storeDayStart(addDays(lastWeekSameDay, 1), tz) } }),
      // Balance alerts: bookings not yet back.
      Booking.find({ status: { $in: ['reserved', 'picked_up'] } }).lean<BookingRow[]>(),
    ]),
    opts.money ? Promise.all([revenueByDay({ from: today, to: today }, { settings, today }), balancesReport({ settings, today })]) : null,
    noAvailability(today),
  ]);

  // Then the summaries, and each overdue booking's collision check, together.
  const [summaryList, collisions] = await Promise.all([summarizeBookings([...scheduled, ...overdue, ...open], today), Promise.all(overdue.map((b) => collisionsFor(b, today)))]);
  const summaries = new Map(summaryList.map((s) => [s.id, s]));
  const summary = (b: BookingRow) => summaries.get(String(b._id))!;

  const schedule = (day: IsoDay): ScheduleItem[] => {
    const items: ScheduleItem[] = [];
    for (const b of scheduled) {
      const s = summary(b);
      const pickedOn = b.pickup?.at ? toStoreDay(b.pickup.at, tz) : undefined;
      if (s.startDate === day && (s.status === 'reserved' || pickedOn === day)) items.push({ kind: 'pickup', done: s.status !== 'reserved', booking: s });
      if (s.endDate === day && (s.status === 'picked_up' || returnedDay(b, tz) === day)) items.push({ kind: 'return', done: s.status !== 'picked_up', booking: s });
    }
    return items.sort((a, b) => Number(a.done) - Number(b.done) || a.kind.localeCompare(b.kind) || a.booking.customerName.localeCompare(b.booking.customerName));
  };
  const todaySchedule = schedule(today);

  const kpis: DashboardDTO['kpis'] = {
    activeRentals: out.length,
    itemsOut: out.reduce((n, b) => n + b.lines.reduce((m, l) => m + l.qty, 0), 0),
    pickupsToday: todaySchedule.filter((i) => i.kind === 'pickup').length,
    dueBackToday: todaySchedule.filter((i) => i.kind === 'return').length,
    returnedToday: todaySchedule.filter((i) => i.kind === 'return' && i.done).length,
    overdueReturns: overdue.length,
    itemsInCleaning: cleaning.reduce((n, b) => n + b.lines.filter((l) => dateToDay(l.blockedUntil) >= today).reduce((m, l) => m + l.qty, 0), 0),
    newBookingsThisWeek: newThisWeek,
    newBookingsLastWeek: newLastWeek,
  };
  if (money) {
    const [revenue, balances] = money;
    kpis.revenueToday = revenue.totals.total;
    kpis.depositsHeld = balances.totals.depositHeld;
  }

  /* Needs attention (D-89): a late item that starves a later booking, then other overdue items, balances, fully booked products. */
  const alerts: DashboardAlert[] = [];
  for (const [i, b] of overdue.entries()) {
    const [hit] = collisions[i]!;
    if (hit) alerts.push({ id: `collision-${String(b._id)}`, kind: 'return_collision', booking: summary(b), next: hit.booking, productName: hit.productName });
    else alerts.push({ id: `overdue-${String(b._id)}`, kind: 'overdue', booking: summary(b) });
  }
  open
    .map(summary)
    .filter((s): s is BookingSummary => Boolean(s) && s.balanceDue > 0)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .forEach((s) => alerts.push({ id: `balance-${s.id}`, kind: 'balance_due', booking: s }));
  alerts.push(...fullyBooked);

  return { asOf: new Date().toISOString(), today, tomorrow, kpis, schedule: { today: todaySchedule, tomorrow: schedule(tomorrow) }, alerts };
}

/** Rentable products with no unit free on any day of the next 30, and when one frees up. */
async function noAvailability(today: IsoDay): Promise<DashboardAlert[]> {
  const products = await Product.find({ rentable: true, status: 'active' }, { name: 1, barcode: 1, stockQty: 1, usableQty: 1 }).lean<{ _id: Types.ObjectId; name: string; barcode?: string; stockQty: number; usableQty: number }[]>();
  if (!products.length) return [];
  const { windows } = await loadBlockingBookings(products.map((p) => String(p._id)), today, today);
  const horizonEnd = addDays(today, HORIZON_DAYS - 1);
  const out: DashboardAlert[] = [];
  for (const p of products) {
    const id = String(p._id);
    if (p.usableQty > 0 && !windows.some((w) => w.lines.some((l) => l.productId === id))) continue;
    const free = freeByDay(id, p.usableQty, windows, today, addDays(today, FREE_FROM_DAYS), today);
    const dayList = Object.keys(free).sort();
    if (dayList.filter((d) => d <= horizonEnd).every((d) => free[d] === 0)) {
      out.push({ id: `noavail-${id}`, kind: 'no_availability', product: { id, name: p.name, barcode: p.barcode ?? '', stockQty: p.stockQty }, freeFrom: dayList.find((d) => d > horizonEnd && free[d]! > 0) });
    }
  }
  return out;
}
