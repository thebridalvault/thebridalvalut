import { addDays, storeDayStart, toStoreDay, type IsoDay } from '../dates';

/*
 * When customer messages go out (docs/whatsapp/plan.md §6). Everything is store-local: "10:00" is
 * ten in the morning in the store's timezone, quiet hours may wrap midnight (21:00–09:00), and the
 * overdue cadence counts store days. Pure; the reminders job and the worker call these.
 */

export interface QuietHours {
  start: string;
  end: string;
}

export interface OverdueCadence {
  /** One a day for this many days after the due day… */
  dailyFor: number;
  /** …then one every this many days… */
  thenEvery: number;
  /** …never more than this many in all. */
  max: number;
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
};

/** Minutes past midnight on the store's clock. */
export function storeMinutes(at: Date, timeZone: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map((x) => [x.type, x.value]));
  return Number(p.hour) * 60 + Number(p.minute);
}

/** The instant a store-local day reaches `hhmm`. */
export function atStoreTime(day: IsoDay, hhmm: string, timeZone: string): Date {
  const start = storeDayStart(day, timeZone);
  const wanted = minutes(hhmm);
  // Midnight plus the minutes, corrected once if a DST change in between moved the clock.
  const guess = new Date(start.getTime() + wanted * 60_000);
  return new Date(guess.getTime() + (wanted - storeMinutes(guess, timeZone)) * 60_000);
}

/** Is `at` inside quiet hours? Equal start and end mean there are none. */
export function inQuietHours(at: Date, quiet: QuietHours, timeZone: string): boolean {
  const s = minutes(quiet.start);
  const e = minutes(quiet.end);
  if (s === e) return false;
  const m = storeMinutes(at, timeZone);
  return s < e ? m >= s && m < e : m >= s || m < e;
}

/** `at` itself when sending is allowed, otherwise the moment quiet hours end. */
export function nextOpen(at: Date, quiet: QuietHours, timeZone: string): Date {
  if (!inQuietHours(at, quiet, timeZone)) return at;
  const today = toStoreDay(at, timeZone);
  const end = atStoreTime(today, quiet.end, timeZone);
  return end > at ? end : atStoreTime(addDays(today, 1), quiet.end, timeZone);
}

/** When a reminder for `eventDay` goes out: `daysBefore` days earlier at `hhmm`, store time. */
export const reminderAt = (eventDay: IsoDay, daysBefore: number, hhmm: string, timeZone: string) => atStoreTime(addDays(eventDay, -daysBefore), hhmm, timeZone);

/**
 * Does an overdue reminder go out on the day the booking is `daysLate` days late, when
 * `sentSoFar` have already gone? Daily for `dailyFor` days, then every `thenEvery` days, up to `max`.
 */
export function overdueDueOn(daysLate: number, sentSoFar: number, c: OverdueCadence): boolean {
  if (daysLate < 1 || sentSoFar >= c.max) return false;
  if (daysLate <= c.dailyFor) return true;
  return (daysLate - c.dailyFor) % c.thenEvery === 0;
}
