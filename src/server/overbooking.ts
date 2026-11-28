import 'server-only';
import { Booking } from '@/models/Booking';
import { Product } from '@/models/Product';
import { effectiveWindow, type WindowBooking, type WindowLine } from '@/lib/availability';
import { BLOCKING_STATUSES } from '@/lib/constants';
import { dateToDay, type IsoDay } from '@/lib/dates';
import { storeToday } from './product-availability';

/*
 * Whole-database double-booking check (B8): the "suspected double-booking" runbook and the
 * post-restore check (docs/backend/runbooks.md §4). Blocking statuses only; a line already back
 * counts as returned. Concurrency peaks on a day some window starts, so only those days are
 * counted. Read only (bv_reports can run it).
 *   overbooked   the stored windows (what checkout checked) hold more units on a day than the
 *                product has at all (stockQty): the hard rule broken, must never happen
 *   late_return  only because an overdue item is still out (it blocks until today + buffer, D-89):
 *                the next customer's booking is at risk (E3, the dashboard alert), not a bug
 *   short        more than are usable now (usableQty, lowered by a damaged or lost return): rebook
 */

export interface Overbooking {
  kind: 'overbooked' | 'late_return' | 'short';
  productId: string;
  sku?: string;
  day: IsoDay;
  blocked: number;
  stockQty: number;
  usableQty: number;
  bookingNumbers: string[];
}

interface Row {
  _id: unknown;
  bookingNumber: string;
  status: WindowBooking['status'];
  lines: { productId: unknown; qty: number; blockedFrom: Date; blockedUntil: Date; endDate: Date; bufferDays: number; returnedOn?: Date }[];
}

export async function findOverbookings(opts: { from?: IsoDay } = {}): Promise<Overbooking[]> {
  const today = await storeToday();
  const from = opts.from ?? today;
  const rows = await Booking.find({ status: { $in: [...BLOCKING_STATUSES] } }, { bookingNumber: 1, status: 1, lines: 1 }).lean<Row[]>();

  const byProduct = new Map<string, { qty: number; from: IsoDay; storedUntil: IsoDay; until: IsoDay; booking: string }[]>();
  for (const b of rows) {
    for (const l of b.lines) {
      const line: WindowLine = { productId: String(l.productId), qty: l.qty, blockedFrom: dateToDay(l.blockedFrom), blockedUntil: dateToDay(l.blockedUntil), endDate: dateToDay(l.endDate), bufferDays: l.bufferDays };
      const w = effectiveWindow(line, b.status === 'picked_up' && l.returnedOn ? 'returned' : b.status, today);
      if (w.blockedUntil < from) continue;
      const list = byProduct.get(line.productId) ?? [];
      list.push({ qty: line.qty, from: w.blockedFrom, storedUntil: line.blockedUntil, until: w.blockedUntil, booking: b.bookingNumber });
      byProduct.set(line.productId, list);
    }
  }
  if (!byProduct.size) return [];

  const products = await Product.find({ _id: { $in: [...byProduct.keys()] } }, { sku: 1, stockQty: 1, usableQty: 1 }).lean<{ _id: unknown; sku?: string; stockQty: number; usableQty: number }[]>();
  const found: Overbooking[] = [];
  for (const p of products) {
    const lines = byProduct.get(String(p._id)) ?? [];
    const starts = [...new Set(lines.map((l) => (l.from < from ? from : l.from)))].sort();
    for (const day of starts) {
      const covering = lines.filter((l) => l.from <= day && l.until >= day);
      const blocked = covering.reduce((n, l) => n + l.qty, 0);
      const stored = covering.filter((l) => l.storedUntil >= day).reduce((n, l) => n + l.qty, 0);
      const kind = stored > p.stockQty ? 'overbooked' : blocked > p.stockQty ? 'late_return' : blocked > p.usableQty ? 'short' : null;
      if (kind) found.push({ kind, productId: String(p._id), sku: p.sku, day, blocked, stockQty: p.stockQty, usableQty: p.usableQty, bookingNumbers: [...new Set(covering.map((l) => l.booking))].sort() });
    }
  }
  return found;
}
