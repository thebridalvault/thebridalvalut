import type { AvailabilityConflict as CartConflict, AvailabilityLineResult as CartCheckResult, AvailabilityLineStatus as CartLineStatus } from '@/services/types';
import { BLOCKING_STATUSES, type BookingStatus } from './constants';
import { addDays, diffDays, eachDay, type IsoDay } from './dates';

/*
 * Pure availability maths (CLAUDE.md hard rule), shared by the POS screens and the route handlers:
 * the checkout transaction re-runs checkCart() on the bookings it re-reads under the product
 * lock (docs/backend/booking-state-machine.md §3). ISO days compare correctly as strings.
 */

export interface WindowLine {
  productId: string;
  qty: number;
  blockedFrom: IsoDay;
  blockedUntil: IsoDay;
  endDate: IsoDay;
  bufferDays: number;
}

export interface WindowBooking {
  id: string;
  status: BookingStatus;
  lines: WindowLine[];
}

/** existing.blockedFrom <= req.blockedUntil && existing.blockedUntil >= req.blockedFrom */
export const overlaps = (a: { blockedFrom: IsoDay; blockedUntil: IsoDay }, b: { blockedFrom: IsoDay; blockedUntil: IsoDay }) =>
  a.blockedFrom <= b.blockedUntil && a.blockedUntil >= b.blockedFrom;

/**
 * The window a line blocks as of `today`. An overdue picked-up item is still out, so
 * it keeps blocking until it can be back and cleaned: today + its buffer (D-89).
 */
export function effectiveWindow(line: WindowLine, status: BookingStatus, today: IsoDay) {
  if (status === 'picked_up' && line.endDate < today) {
    const until = addDays(today, line.bufferDays);
    return { blockedFrom: line.blockedFrom, blockedUntil: until > line.blockedUntil ? until : line.blockedUntil };
  }
  return { blockedFrom: line.blockedFrom, blockedUntil: line.blockedUntil };
}

/** Free units of one product per day in [from, to]. */
export function freeByDay(productId: string, usableQty: number, bookings: WindowBooking[], from: IsoDay, to: IsoDay, today: IsoDay): Record<IsoDay, number> {
  const out: Record<IsoDay, number> = {};
  const lines = bookings
    .filter((b) => BLOCKING_STATUSES.includes(b.status))
    .flatMap((b) => b.lines.filter((l) => l.productId === productId).map((l) => ({ qty: l.qty, ...effectiveWindow(l, b.status, today) })));
  for (const day of eachDay(from, to)) {
    const used = lines.reduce((n, l) => (l.blockedFrom <= day && l.blockedUntil >= day ? n + l.qty : n), 0);
    out[day] = Math.max(0, usableQty - used);
  }
  return out;
}

/** Seed check: no product is booked beyond its stock on any day, by the stored windows. */
export function findDoubleBookings(products: { id: string; stockQty: number }[], bookings: WindowBooking[]): string[] {
  const problems: string[] = [];
  for (const p of products) {
    const lines = bookings
      .filter((b) => BLOCKING_STATUSES.includes(b.status))
      .flatMap((b) => b.lines.filter((l) => l.productId === p.id).map((l) => ({ ...l, bookingId: b.id })));
    for (const a of lines) {
      const used = lines.filter((b) => overlaps(a, b)).reduce((n, b) => n + b.qty, 0);
      // Pairwise sum is an upper bound; good enough to flag a fixture mistake.
      if (used > p.stockQty) problems.push(`${p.id}: booking ${a.bookingId} overlaps ${used} units > stock ${p.stockQty}`);
    }
  }
  return problems;
}

/** Units of a product blocked on `day`, with overdue items still counted as out. */
export function usedOn(productId: string, bookings: WindowBooking[], day: IsoDay, today: IsoDay): number {
  let used = 0;
  for (const b of bookings) {
    if (!BLOCKING_STATUSES.includes(b.status)) continue;
    for (const l of b.lines) {
      if (l.productId !== productId) continue;
      const w = effectiveWindow(l, b.status, today);
      if (w.blockedFrom <= day && w.blockedUntil >= day) used += l.qty;
    }
  }
  return used;
}

/* ---------- cart check (POST /api/availability/check and checkout, D-121) ---------- */

export interface CartCheckProduct {
  id: string;
  status: string;
  rentable: boolean;
  sellable: boolean;
  usableQty: number;
  /** Resolved buffer (product override or store default) a new line would snapshot. */
  bufferDays: number;
}

export type CartCheckLine =
  | { type: 'sale'; productId: string; qty: number }
  | { type: 'rental'; productId: string; qty: number; startDate: IsoDay; endDate: IsoDay };

interface Claim {
  from: IsoDay;
  until: IsoDay | null;
  qty: number;
  conflict: CartConflict;
}

const covers = (c: { from: IsoDay; until: IsoDay | null }, day: IsoDay) => c.from <= day && (c.until === null || c.until >= day);

/** How far ahead the next-available search looks. */
const SEARCH_DAYS = 366;

/**
 * Checks a cart against the blocking bookings with the hard rule (CLAUDE.md): a rental line
 * needs `qty` free units on every day of [start, end + buffer]; a sale needs `qty` units that
 * no booking from today onwards still counts on (a sale reduces stock for good, E8). Overdue
 * items keep blocking until today + buffer (D-89). Lines are taken in order, so a later line
 * can't reuse units an earlier line of the same cart already holds; a failing line holds nothing.
 */
export function checkCart(
  lines: CartCheckLine[],
  products: Map<string, CartCheckProduct>,
  bookings: WindowBooking[],
  today: IsoDay,
  { excludeBookingId }: { excludeBookingId?: string } = {}
): { ok: boolean; lines: CartCheckResult[] } {
  const claims = new Map<string, Claim[]>();
  const existing = new Map<string, Claim[]>();
  for (const b of bookings) {
    if (b.id === excludeBookingId || !BLOCKING_STATUSES.includes(b.status)) continue;
    for (const l of b.lines) {
      if (!products.has(l.productId)) continue;
      const w = effectiveWindow(l, b.status, today);
      const list = existing.get(l.productId) ?? [];
      list.push({ from: w.blockedFrom, until: w.blockedUntil, qty: l.qty, conflict: { kind: 'booking', bookingId: b.id, status: b.status, blockedFrom: w.blockedFrom, blockedUntil: w.blockedUntil, endDate: l.endDate, qty: l.qty } });
      existing.set(l.productId, list);
    }
  }

  const results = lines.map((line, lineIndex): CartCheckResult => {
    const p = products.get(line.productId);
    const base = { lineIndex, type: line.type, productId: line.productId, requestedQty: line.qty, ...(line.type === 'rental' ? { startDate: line.startDate, endDate: line.endDate } : {}) };
    const reason = !p ? 'not_found' : p.status !== 'active' || p.usableQty < 1 ? 'inactive' : line.type === 'rental' && !p.rentable ? 'not_rentable' : line.type === 'sale' && !p.sellable ? 'not_sellable' : null;
    if (!p || reason) return { ...base, availableQty: 0, usableQty: p?.usableQty ?? 0, status: 'product_unavailable', reason: reason ?? 'not_found', conflicts: [] };

    const held = [...(existing.get(p.id) ?? []), ...(claims.get(p.id) ?? [])];
    const freeOn = (day: IsoDay) => p.usableQty - held.reduce((n, c) => (covers(c, day) ? n + c.qty : n), 0);

    let from: IsoDay;
    let until: IsoDay;
    if (line.type === 'rental') {
      from = line.startDate;
      until = addDays(line.endDate, p.bufferDays);
    } else {
      // A sale must leave every future booking its units: check from today to the last held day.
      from = today;
      until = held.reduce((m, c) => (c.until !== null && c.until > m ? c.until : m), today);
    }
    const availableQty = Math.max(0, Math.min(...eachDay(from, until).map(freeOn)));
    const window = { blockedFrom: from, blockedUntil: until };
    const conflicts = held.filter((c) => overlaps({ blockedFrom: c.from, blockedUntil: c.until ?? '9999-12-31' }, window)).map((c) => c.conflict);
    const ok = line.qty <= availableQty;
    const status: CartLineStatus = !ok ? 'unavailable' : availableQty === line.qty && p.usableQty > 1 ? 'last_one' : 'available';

    let nextAvailableStart: IsoDay | undefined;
    if (!ok && line.type === 'rental') {
      const span = diffDays(line.startDate, line.endDate) + p.bufferDays;
      const horizon = addDays(line.startDate, SEARCH_DAYS + span);
      const free = eachDay(addDays(line.startDate, 1), horizon).map((d) => freeOn(d) >= line.qty);
      // free[i] is day start + 1 + i; find the first run of span + 1 free days.
      let run = 0;
      for (let i = 0; i < free.length; i++) {
        run = free[i] ? run + 1 : 0;
        if (run === span + 1) {
          nextAvailableStart = addDays(line.startDate, i - span + 1);
          break;
        }
      }
    }

    if (ok) {
      const list = claims.get(p.id) ?? [];
      list.push({ from, until: line.type === 'rental' ? until : null, qty: line.qty, conflict: { kind: 'cart', cartLineIndex: lineIndex, blockedFrom: from, blockedUntil: line.type === 'rental' ? until : null, qty: line.qty } });
      claims.set(p.id, list);
    }

    return {
      ...base,
      availableQty,
      usableQty: p.usableQty,
      status,
      ...(line.type === 'rental' ? { blockedFrom: from, blockedUntil: until, bufferDays: p.bufferDays } : {}),
      conflicts,
      ...(nextAvailableStart ? { nextAvailableStart } : {}),
    };
  });

  return { ok: results.every((r) => r.status === 'available' || r.status === 'last_one'), lines: results };
}
