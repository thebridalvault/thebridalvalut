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

/** Either form of a whole day: `YYYY-MM-DD`, or the UTC-midnight Date the models store. */
export type DayLike = IsoDay | Date;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalises to UTC midnight. `YYYY-MM-DD` is taken as that calendar day; a Date keeps its UTC
 * calendar day (callers turn an instant into the store's day with toStoreDay() first).
 */
export function toUTCDay(value: DayLike): Date {
  if (typeof value === 'string') {
    if (!DAY_RE.test(value)) throw new RangeError(`Not a YYYY-MM-DD day: ${value}`);
    const ms = parseDay(value);
    if (formatDay(ms) !== value) throw new RangeError(`Not a real calendar day: ${value}`);
    return new Date(ms);
  }
  if (Number.isNaN(value.getTime())) throw new RangeError('Invalid date.');
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

const toMs = (d: DayLike) => (typeof d === 'string' ? parseDay(d) : toUTCDay(d).getTime());

/**
 * The days a rental blocks (CLAUDE.md hard rule): from the start day to the end day plus the
 * cleaning buffer, both inclusive. A 5-day rental (1st–5th) with 2 buffer days blocks 1st–7th.
 * Returns the same form it was given (strings in, strings out; Dates in, Dates out).
 */
export function computeBlockWindow<D extends DayLike>(start: D, end: D, bufferDays: number): { blockedFrom: D; blockedUntil: D } {
  if (!Number.isInteger(bufferDays) || bufferDays < 0) throw new RangeError('bufferDays must be a whole number ≥ 0.');
  if (toMs(end) < toMs(start)) throw new RangeError('The end day must be on or after the start day.');
  if (typeof start === 'string') return { blockedFrom: start, blockedUntil: addDays(end as IsoDay, bufferDays) as D };
  return { blockedFrom: toUTCDay(start) as D, blockedUntil: addDays(toUTCDay(end as Date), bufferDays) as D };
}

/** existing.blockedFrom <= requested.blockedUntil && existing.blockedUntil >= requested.blockedFrom (inclusive days). */
export function rangesOverlap(a: { blockedFrom: DayLike; blockedUntil: DayLike }, b: { blockedFrom: DayLike; blockedUntil: DayLike }): boolean {
  return toMs(a.blockedFrom) <= toMs(b.blockedUntil) && toMs(a.blockedUntil) >= toMs(b.blockedFrom);
}

/** A day as the UTC-midnight Date the models store (data-model.md conventions). */
export function dayToDate(day: IsoDay): Date {
  return new Date(parseDay(day));
}

/** The stored UTC-midnight Date back to `YYYY-MM-DD`. */
export function dateToDay(date: Date): IsoDay {
  return formatDay(date.getTime());
}

export function addDays(day: IsoDay, n: number): IsoDay;
export function addDays(day: Date, n: number): Date;
export function addDays(day: DayLike, n: number): DayLike {
  if (typeof day !== 'string') return new Date(toUTCDay(day).getTime() + n * DAY_MS);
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
 */
export function toStoreDay(at: Date, timeZone: string): IsoDay {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/**
 * The first instant of a store-local day (B5: order lists filter `createdAt` by store days).
 * Starts from UTC midnight and walks back by the zone's offset; a second pass settles DST edges.
 */
export function storeDayStart(day: IsoDay, timeZone: string): Date {
  const offsetAt = (ms: number) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
        .formatToParts(new Date(ms))
        .map((x) => [x.type, x.value])
    );
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) - ms;
  };
  const midnight = parseDay(day);
  let at = midnight - offsetAt(midnight);
  at = midnight - offsetAt(at);
  return new Date(at);
}

/** Formats an ISO timestamp in the store timezone (pass both from StoreSettings). */
export function formatInstant(iso: string, opts: Intl.DateTimeFormatOptions, locale?: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone }).format(new Date(iso));
}

/**
 * formatInstant for screens. A screen is rendered on the server (Node's ICU) and again in the
 * browser, whose ICU can print the am/pm marker differently ("2:09 PM" vs "2:09 pm") or with a
 * narrow no-break space before it; text that differs breaks hydration. This pins both: lower case
 * (as current browsers print it for en-IN) and a plain space.
 */
export function formatInstantStable(iso: string, opts: Intl.DateTimeFormatOptions, locale?: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone })
    .formatToParts(new Date(iso))
    .map((p) => (p.type === 'dayPeriod' ? p.value.toLocaleLowerCase(locale) : p.type === 'literal' ? p.value.replace(/[\u00a0\u202f]/g, ' ') : p.value))
    .join('');
}
