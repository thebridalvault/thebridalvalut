import 'server-only';
import mongoose, { type ClientSession } from 'mongoose';
import { checkCart, freeByDay, effectiveWindow, type CartCheckLine, type CartCheckProduct, type WindowBooking, type WindowLine } from '@/lib/availability';
import { BLOCKING_STATUSES, type BookingStatus } from '@/lib/constants';
import { addDays, dateToDay, dayToDate, toStoreDay, type IsoDay } from '@/lib/dates';
import { Booking } from '@/models/Booking';
import { Customer } from '@/models/Customer';
import { Product } from '@/models/Product';
import type { AvailabilityCheckResult, AvailabilityWindow, ProductAvailability } from '@/services/types';
import { failures } from './errors';
import { getStoreSettings } from './settings';

/*
 * Availability reads for screens (api-contract §3 B5, shipped with B3: D-282). They run the
 * same pure maths as the POS cart and the checkout re-check (src/lib/availability.ts) on the
 * blocking bookings read from MongoDB, so the POS, the timeline and checkout agree:
 *   a rental blocks [start, end + buffer]; only reserved, picked_up and returned block;
 *   overdue items still out keep blocking until today + buffer (D-89).
 * Advisory only: nothing here locks; checkout re-checks inside its transaction (B5).
 */

export async function storeToday(): Promise<IsoDay> {
  return toStoreDay(new Date(), (await getStoreSettings()).timezone);
}

export async function defaultBufferDays(): Promise<number> {
  return (await getStoreSettings()).rental.defaultBufferDays;
}

interface StoredLine {
  productId: unknown;
  qty: number;
  endDate: Date;
  blockedFrom: Date;
  blockedUntil: Date;
  bufferDays: number;
  returnedOn?: Date | null;
}
interface StoredBooking {
  _id: unknown;
  bookingNumber: string;
  customerId: unknown;
  status: BookingStatus;
  lines: StoredLine[];
}

export interface LoadedBookings {
  /** For the pure checks. A line already back in a booking that is still out counts as returned (its stored window is final). */
  windows: WindowBooking[];
  rows: StoredBooking[];
}

/**
 * Blocking bookings with a line for one of `productIds` that can still reach `from`: its stored
 * window ends on or after `from`, or it is overdue and still out (blocks until today + buffer).
 */
export async function loadBlockingBookings(productIds: string[], from: IsoDay, today: IsoDay, opts: { session?: ClientSession } = {}): Promise<LoadedBookings> {
  if (!productIds.length) return { windows: [], rows: [] };
  const ids = productIds.map((id) => new mongoose.Types.ObjectId(id));
  const rows = await Booking.find(
    {
      status: { $in: [...BLOCKING_STATUSES] },
      lines: { $elemMatch: { productId: { $in: ids }, $or: [{ blockedUntil: { $gte: dayToDate(from) } }, { endDate: { $lt: dayToDate(today) }, returnedOn: { $exists: false } }] } },
    },
    { bookingNumber: 1, customerId: 1, status: 1, lines: 1 }
  )
    .session(opts.session ?? null)
    .lean<StoredBooking[]>();

  const wanted = new Set(productIds);
  const windows: WindowBooking[] = [];
  for (const b of rows) {
    const out: WindowLine[] = [];
    const back: WindowLine[] = [];
    for (const l of b.lines) {
      const productId = String(l.productId);
      if (!wanted.has(productId)) continue;
      const line: WindowLine = { productId, qty: l.qty, blockedFrom: dateToDay(l.blockedFrom), blockedUntil: dateToDay(l.blockedUntil), endDate: dateToDay(l.endDate), bufferDays: l.bufferDays };
      (b.status === 'picked_up' && l.returnedOn ? back : out).push(line);
    }
    if (out.length) windows.push({ id: String(b._id), status: b.status, lines: out });
    if (back.length) windows.push({ id: String(b._id), status: 'returned', lines: back });
  }
  return { windows, rows };
}

/** GET /api/products/[id]/availability: the windows that touch [from, to] and free units per day. */
export async function productAvailability(id: string, from: IsoDay, to: IsoDay): Promise<ProductAvailability> {
  const product = await Product.findById(id, { stockQty: 1, usableQty: 1 }).lean();
  if (!product) throw failures.notFound('That product');
  const today = await storeToday();
  const { windows: bookings, rows } = await loadBlockingBookings([id], from, today);

  const customers = await Customer.find({ _id: { $in: [...new Set(rows.map((b) => String(b.customerId)))] } }, { name: 1 }).lean();
  const nameOf = new Map(customers.map((c) => [String(c._id), c.name]));
  const byId = new Map(rows.map((b) => [String(b._id), b]));

  const windows: AvailabilityWindow[] = [];
  for (const b of bookings) {
    const row = byId.get(b.id)!;
    for (const l of b.lines) {
      const w = effectiveWindow(l, b.status, today);
      // The same overlap rule as the double-booking check, against the asked range.
      if (!(w.blockedFrom <= to && w.blockedUntil >= from)) continue;
      windows.push({
        bookingId: b.id,
        bookingNumber: row.bookingNumber,
        customerName: nameOf.get(String(row.customerId)) ?? 'Unknown customer',
        status: row.status,
        qty: l.qty,
        // The model derives blockedFrom = startDate.
        startDate: l.blockedFrom,
        endDate: l.endDate,
        blockedFrom: w.blockedFrom,
        blockedUntil: w.blockedUntil,
        bufferDays: l.bufferDays,
      });
    }
  }
  windows.sort((a, b) => a.blockedFrom.localeCompare(b.blockedFrom));
  return { from, to, today, stockQty: product.stockQty, usableQty: product.usableQty, windows, freeByDay: freeByDay(id, product.usableQty, bookings, from, to, today) };
}

/** POST /api/availability/check (D-121): per line, the free count and, when short, the conflicts and the next free start. */
export async function checkAvailability(input: { lines: CartCheckLine[]; excludeBookingId?: string }): Promise<AvailabilityCheckResult> {
  const ids = [...new Set(input.lines.map((l) => l.productId))];
  const [rows, today, buffer] = await Promise.all([
    Product.find({ _id: { $in: ids } }, { status: 1, rentable: 1, sellable: 1, usableQty: 1, bufferDays: 1 }).lean(),
    storeToday(),
    defaultBufferDays(),
  ]);
  const products = new Map<string, CartCheckProduct>(
    rows.map((p) => [String(p._id), { id: String(p._id), status: p.status, rentable: p.rentable, sellable: p.sellable, usableQty: p.usableQty, bufferDays: p.bufferDays ?? buffer }])
  );
  // Backdated rentals can start before today; sales look from today on.
  const from = input.lines.reduce((m, l) => (l.type === 'rental' && l.startDate < m ? l.startDate : m), today);
  const { windows } = await loadBlockingBookings([...products.keys()], from, today);
  const result = checkCart(input.lines, products, windows, today, { excludeBookingId: input.excludeBookingId });
  return { ...result, today };
}

/**
 * The ids among `candidates` with at least one unit free on every day a booking for
 * [from, to] would block: [from, to + the product's buffer] (D-101).
 */
export async function freeForDates(candidates: { id: string; usableQty: number; bufferDays?: number | null }[], from: IsoDay, to: IsoDay): Promise<Set<string>> {
  const [today, buffer] = await Promise.all([storeToday(), defaultBufferDays()]);
  const { windows } = await loadBlockingBookings(
    candidates.map((c) => c.id),
    from,
    today
  );
  const free = new Set<string>();
  for (const c of candidates) {
    if (c.usableQty < 1) continue;
    const days = freeByDay(c.id, c.usableQty, windows, from, addDays(to, c.bufferDays ?? buffer), today);
    if (Object.values(days).every((n) => n >= 1)) free.add(c.id);
  }
  return free;
}
