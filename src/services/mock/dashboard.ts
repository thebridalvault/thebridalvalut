import { BLOCKING_STATUSES } from '@/lib/booking-status';
import { addDays, eachDay, toStoreDay } from '@/lib/day';
import type { DashboardService } from '../dashboard';
import type { BookingSummary, DashboardAlert, DashboardDTO, ScheduleItem } from '../types';
import { effectiveWindow, freeByDay, usedOn } from './availability';
import { bookingMoney, currentActor, mockDb, summarizeBooking, weekStart } from './db';
import { revenueByDay } from './reports';
import { isScenario, simulate } from './scenario';

const HORIZON_DAYS = 30;

export function computeDashboard(isAdmin: boolean): DashboardDTO {
  const db = mockDb();
  const { today } = db;
  const tomorrow = addDays(today, 1);
  const tz = db.settings.timezone;
  const dayOf = (iso?: string) => (iso ? toStoreDay(new Date(iso), tz) : undefined);
  const all = db.bookings.map((b) => ({ b, s: summarizeBooking(b) }));

  const schedule = (day: string): ScheduleItem[] => {
    const items: ScheduleItem[] = [];
    for (const { b, s } of all) {
      if (s.status === 'cancelled') continue;
      if (s.startDate === day && (s.status === 'reserved' || dayOf(b.pickedUpAt) === day)) items.push({ kind: 'pickup', done: s.status !== 'reserved', booking: s });
      if (s.endDate === day && (s.status === 'picked_up' || dayOf(b.returnedAt) === day)) items.push({ kind: 'return', done: s.status !== 'picked_up', booking: s });
    }
    return items.sort((a, b) => Number(a.done) - Number(b.done) || a.kind.localeCompare(b.kind) || a.booking.customerName.localeCompare(b.booking.customerName));
  };

  const pickedUp = all.filter(({ s }) => s.status === 'picked_up');
  const overdue = pickedUp.filter(({ s }) => s.endDate < today);
  const thisWeek = weekStart(today);
  const lastWeekStart = addDays(thisWeek, -7);
  const lastWeekSameDay = addDays(lastWeekStart, eachDay(thisWeek, today).length - 1);
  const createdDay = (s: BookingSummary) => dayOf(s.createdAt)!;
  const todaySchedule = schedule(today);

  const kpis: DashboardDTO['kpis'] = {
    activeRentals: pickedUp.length,
    itemsOut: pickedUp.reduce((n, { s }) => n + s.itemCount, 0),
    pickupsToday: todaySchedule.filter((i) => i.kind === 'pickup').length,
    dueBackToday: todaySchedule.filter((i) => i.kind === 'return').length,
    returnedToday: todaySchedule.filter((i) => i.kind === 'return' && i.done).length,
    overdueReturns: overdue.length,
    itemsInCleaning: all
      .filter(({ s }) => s.status === 'returned')
      .reduce((n, { b }) => n + b.lines.filter((l) => l.blockedUntil >= today).reduce((m, l) => m + l.qty, 0), 0),
    newBookingsThisWeek: all.filter(({ s }) => createdDay(s) >= thisWeek).length,
    newBookingsLastWeek: all.filter(({ s }) => createdDay(s) >= lastWeekStart && createdDay(s) <= lastWeekSameDay).length,
  };
  if (isAdmin) {
    kpis.revenueToday = revenueByDay(today, today).totals.total;
    kpis.depositsHeld = db.bookings.reduce((n, b) => n + bookingMoney(b).depositHeld, 0);
  }

  /* Needs attention (D-89). */
  const alerts: DashboardAlert[] = [];
  const collided = new Set<string>();
  // E3: an overdue item collides when a later booking needs a unit that isn't back and cleaned in time.
  for (const { b, s } of overdue) {
    for (const line of b.lines) {
      if (collided.has(b.id)) break;
      const product = db.products.find((p) => p.id === line.productId)!;
      const out = effectiveWindow(line, b.status, today);
      const next = all
        .filter(({ b: o, s: os }) => o.id !== b.id && os.status === 'reserved')
        .sort((x, y) => x.s.startDate.localeCompare(y.s.startDate))
        .find(({ b: o }) =>
          o.lines.some(
            (l) =>
              l.productId === line.productId &&
              l.blockedFrom <= out.blockedUntil &&
              eachDay(l.blockedFrom, out.blockedUntil < l.blockedUntil ? out.blockedUntil : l.blockedUntil).some((d) => usedOn(product.id, db.bookings, d, today) > product.usableQty)
          )
        );
      if (next) {
        collided.add(b.id);
        alerts.push({ id: `collision-${b.id}`, kind: 'return_collision', booking: s, next: next.s, productName: line.name });
      }
    }
  }
  for (const { b, s } of overdue) if (!collided.has(b.id)) alerts.push({ id: `overdue-${b.id}`, kind: 'overdue', booking: s });
  all
    .filter(({ s }) => (s.status === 'reserved' || s.status === 'picked_up') && s.balanceDue > 0)
    .sort((x, y) => x.s.startDate.localeCompare(y.s.startDate))
    .forEach(({ s }) => alerts.push({ id: `balance-${s.id}`, kind: 'balance_due', booking: s }));
  const horizonEnd = addDays(today, HORIZON_DAYS - 1);
  for (const p of db.products) {
    if (!p.rentable || p.status !== 'active') continue;
    const window = freeByDay(p.id, p.usableQty, db.bookings.filter((x) => BLOCKING_STATUSES.includes(x.status)), today, addDays(today, 120), today);
    const days = Object.keys(window).sort();
    if (days.filter((d) => d <= horizonEnd).every((d) => window[d] === 0)) {
      alerts.push({ id: `noavail-${p.id}`, kind: 'no_availability', product: { id: p.id, name: p.name, barcode: p.barcode, stockQty: p.stockQty }, freeFrom: days.find((d) => d > horizonEnd && window[d]! > 0) });
    }
  }

  return { asOf: new Date().toISOString(), today, tomorrow, kpis, schedule: { today: todaySchedule, tomorrow: schedule(tomorrow) }, alerts };
}

function quietDay(dto: DashboardDTO): DashboardDTO {
  const zero = Object.fromEntries(Object.entries(dto.kpis).map(([k]) => [k, 0])) as unknown as DashboardDTO['kpis'];
  return { ...dto, kpis: zero, schedule: { today: [], tomorrow: [] }, alerts: [] };
}

export const mockDashboard: DashboardService = {
  async get() {
    await simulate();
    const actor = await currentActor();
    const dto = computeDashboard(actor.role === 'admin');
    return isScenario('empty') ? quietDay(dto) : dto;
  },
};
