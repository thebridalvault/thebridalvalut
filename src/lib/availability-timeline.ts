import { addDays, addMonths, daysInMonth, diffDays, type IsoDay } from './day';

/*
 * Pure maths for the product availability timeline (AD-04). Built only from each window's
 * blockedFrom / blockedUntil and its snapshotted buffer, so it shows exactly what the
 * double-booking rule blocks: a window covers day d when blockedFrom <= d && blockedUntil >= d.
 * Client-safe (no Mongoose); scripts/check-availability.ts checks it against the seed.
 */

/** Months shown: the current one and the next six, so "the next 6 months" is always fully covered. */
export const TIMELINE_MONTHS = 7;

export function timelineRange(today: IsoDay) {
  const from = addMonths(today, 0);
  const lastMonth = addMonths(today, TIMELINE_MONTHS - 1);
  return { from, to: addDays(lastMonth, daysInMonth(lastMonth) - 1) };
}

export interface TimelineWindow {
  bookingId: string;
  qty: number;
  blockedFrom: IsoDay;
  blockedUntil: IsoDay;
  bufferDays: number;
}

/** The rented part and the cleaning part of a window (both inclusive). Cleaning = the last `bufferDays` blocked days. */
export function splitWindow(w: Pick<TimelineWindow, 'blockedFrom' | 'blockedUntil' | 'bufferDays'>) {
  const cleaningStart = addDays(w.blockedUntil, 1 - w.bufferDays);
  const rentedUntil = cleaningStart > w.blockedFrom ? addDays(cleaningStart, -1) : null;
  return {
    rented: rentedUntil ? { from: w.blockedFrom, until: rentedUntil } : null,
    cleaning: w.bufferDays > 0 ? { from: cleaningStart > w.blockedFrom ? cleaningStart : w.blockedFrom, until: w.blockedUntil } : null,
  };
}

export const covers = (w: Pick<TimelineWindow, 'blockedFrom' | 'blockedUntil'>, day: IsoDay) => w.blockedFrom <= day && w.blockedUntil >= day;

export type DayState = 'free' | 'partial' | 'booked' | 'cleaning' | 'unavailable';

/**
 * State of each day: `free` (every usable unit free), `partial` (some free, qty > 1 only),
 * `booked` (none free and a rental covers it), `cleaning` (none free, only buffers cover it),
 * `unavailable` (no usable units: out of service or inactive).
 */
export function dayStates(days: IsoDay[], windows: TimelineWindow[], usableQty: number): Record<IsoDay, { state: DayState; free: number }> {
  const out: Record<IsoDay, { state: DayState; free: number }> = {};
  const parts = windows.map((w) => ({ w, ...splitWindow(w) }));
  for (const day of days) {
    if (usableQty <= 0) {
      out[day] = { state: 'unavailable', free: 0 };
      continue;
    }
    let used = 0;
    let rented = false;
    for (const p of parts) {
      if (!covers(p.w, day)) continue;
      used += p.w.qty;
      if (p.rented && covers({ blockedFrom: p.rented.from, blockedUntil: p.rented.until }, day)) rented = true;
    }
    const free = Math.max(0, usableQty - used);
    out[day] = { state: free === usableQty ? 'free' : free > 0 ? 'partial' : rented ? 'booked' : 'cleaning', free };
  }
  return out;
}

/** Packs windows into lanes so none overlap within a lane (earliest start first). */
export function packLanes<W extends Pick<TimelineWindow, 'blockedFrom' | 'blockedUntil'>>(windows: W[]): W[][] {
  const lanes: W[][] = [];
  for (const w of [...windows].sort((a, b) => a.blockedFrom.localeCompare(b.blockedFrom) || b.blockedUntil.localeCompare(a.blockedUntil))) {
    const lane = lanes.find((l) => l[l.length - 1]!.blockedUntil < w.blockedFrom);
    if (lane) lane.push(w);
    else lanes.push([w]);
  }
  return lanes;
}

/** A window clipped to one month: grid columns (1 = the 1st) for the rented and cleaning parts. */
export interface MonthSegment<W> {
  window: W;
  startCol: number;
  endCol: number;
  rentedDays: number;
  cleaningDays: number;
  /** Continues from the previous month / into the next one. */
  continuesBefore: boolean;
  continuesAfter: boolean;
}

export function monthSegments<W extends TimelineWindow>(windows: W[], monthStart: IsoDay, monthEnd: IsoDay): MonthSegment<W>[] {
  const segs: MonthSegment<W>[] = [];
  for (const w of windows) {
    if (!(w.blockedFrom <= monthEnd && w.blockedUntil >= monthStart)) continue;
    const from = w.blockedFrom > monthStart ? w.blockedFrom : monthStart;
    const until = w.blockedUntil < monthEnd ? w.blockedUntil : monthEnd;
    const { rented, cleaning } = splitWindow(w);
    const overlapDays = (r: { from: IsoDay; until: IsoDay } | null) => {
      if (!r) return 0;
      const a = r.from > from ? r.from : from;
      const b = r.until < until ? r.until : until;
      return a <= b ? diffDays(a, b) + 1 : 0;
    };
    segs.push({
      window: w,
      startCol: diffDays(monthStart, from) + 1,
      endCol: diffDays(monthStart, until) + 1,
      rentedDays: overlapDays(rented),
      cleaningDays: overlapDays(cleaning),
      continuesBefore: w.blockedFrom < monthStart,
      continuesAfter: w.blockedUntil > monthEnd,
    });
  }
  return segs;
}

/** Counts of each state over some days, for a month's text summary. */
export function summarize(days: IsoDay[], states: Record<IsoDay, { state: DayState }>) {
  const n: Record<DayState, number> = { free: 0, partial: 0, booked: 0, cleaning: 0, unavailable: 0 };
  for (const d of days) n[states[d]!.state] += 1;
  return n;
}
