import { addDays, eachDay, toStoreDay, type IsoDay } from '@/lib/day';
import { ApiError } from '../errors';
import type { ReportsService } from '../reports';
import type { RevenueReport } from '../types';
import { mockDb, requireAdmin } from './db';
import type { MockPayment } from './fixtures';
import { isScenario, simulate } from './scenario';

/* D-78: revenue = money taken for sales, rentals and fees, minus refunds. Deposits are held, not earned. */
const RENTAL_KINDS: MockPayment['kind'][] = ['rental', 'late_fee', 'damage_charge', 'extension_fee'];

export function revenueByDay(from: IsoDay, to: IsoDay): RevenueReport {
  const db = mockDb();
  const rows = new Map(eachDay(from, to).map((day) => [day, { day, sales: 0, rentals: 0 }]));
  if (!isScenario('empty')) {
    for (const p of db.payments) {
      const row = rows.get(toStoreDay(new Date(p.at), db.settings.timezone));
      if (!row) continue;
      if (p.kind === 'sale' && p.direction === 'in') row.sales += p.amount;
      else if (RENTAL_KINDS.includes(p.kind) && p.direction === 'in') row.rentals += p.amount;
      else if (p.kind === 'refund' && p.direction === 'out') {
        // Refunds reduce the stream they came from.
        if (p.bookingId) row.rentals -= p.amount;
        else row.sales -= p.amount;
      }
    }
  }
  const list = [...rows.values()];
  const sales = list.reduce((n, r) => n + r.sales, 0);
  const rentals = list.reduce((n, r) => n + r.rentals, 0);
  return { from, to, rows: list, totals: { sales, rentals, total: sales + rentals } };
}

export const mockReports: ReportsService = {
  async revenue(query) {
    await simulate();
    await requireAdmin();
    const { today } = mockDb();
    if ('days' in query && !(Number.isInteger(query.days) && query.days >= 1 && query.days <= 366)) {
      throw new ApiError('VALIDATION_FAILED', 'Choose between 1 and 366 days.', 400);
    }
    const [from, to] = 'days' in query ? [addDays(today, -(query.days - 1)), today] : [query.from, query.to];
    if (!from || !to || from > to) throw new ApiError('VALIDATION_FAILED', 'Choose a start date on or before the end date.', 400);
    return revenueByDay(from, to);
  },
};
