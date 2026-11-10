/*
 * Whole-UTC-day helpers for calendar UI. A day is an ISO date string `YYYY-MM-DD`.
 * "Today" is never computed here: callers pass it in from toStoreDay() (CLAUDE.md).
 */
export type IsoDay = string;

const DAY_MS = 86_400_000;

export function parseDay(day: IsoDay): number {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

export function formatDay(ms: number): IsoDay {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(day: IsoDay, n: number): IsoDay {
  return formatDay(parseDay(day) + n * DAY_MS);
}

export function diffDays(from: IsoDay, to: IsoDay): number {
  return Math.round((parseDay(to) - parseDay(from)) / DAY_MS);
}

/** Inclusive list of days from `from` to `to`. */
export function eachDay(from: IsoDay, to: IsoDay): IsoDay[] {
  const out: IsoDay[] = [];
  for (let t = parseDay(from), end = parseDay(to); t <= end; t += DAY_MS) out.push(formatDay(t));
  return out;
}

export function startOfMonth(day: IsoDay): IsoDay {
  return `${day.slice(0, 7)}-01`;
}

export function addMonths(day: IsoDay, n: number): IsoDay {
  const d = new Date(parseDay(startOfMonth(day)));
  d.setUTCMonth(d.getUTCMonth() + n);
  return formatDay(d.getTime());
}

/** Monday-first weekday index, 0..6. */
export function weekdayMon(day: IsoDay): number {
  return (new Date(parseDay(day)).getUTCDay() + 6) % 7;
}

export function daysInMonth(day: IsoDay): number {
  const d = new Date(parseDay(startOfMonth(day)));
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

export function formatDayLabel(day: IsoDay, opts: Intl.DateTimeFormatOptions, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' }).format(new Date(parseDay(day)));
}

/**
 * The store-local calendar day of an instant, as a whole UTC day (D-27, booking-state-machine E18).
 * Interim home until `toStoreDay()` in src/lib/dates.ts (Phase 1) lands; same semantics.
 */
export function toStoreDay(at: Date, timeZone: string): IsoDay {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** Formats an ISO timestamp in the store timezone (pass both from StoreSettings). */
export function formatInstant(iso: string, opts: Intl.DateTimeFormatOptions, locale?: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone }).format(new Date(iso));
}
