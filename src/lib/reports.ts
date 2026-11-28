import { addDays, addMonths, daysInMonth, diffDays, startOfMonth, weekdayMon, type IsoDay } from './day';

/*
 * Report periods and arithmetic (Phase 9, D-203). Pure and shared: the server resolves
 * presets against its own store-local today (so the client never waits for settings first,
 * D-93), and the screens, the report handlers and the CSV export use the same rules.
 */

export const REPORT_PRESETS = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'this_year', label: 'This year' },
  { value: '12m', label: 'Last 12 months' },
] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number]['value'];

export const COMPARE_MODES = [
  { value: 'previous', label: 'Previous period' },
  { value: 'last_year', label: 'Same period last year' },
  { value: 'none', label: 'No comparison' },
] as const;
export type CompareMode = (typeof COMPARE_MODES)[number]['value'];

export type RevenueGroup = 'day' | 'week' | 'month';

/** A report's period: a preset the server resolves, or explicit days (inclusive). `days` is the dashboard's D-93 form. */
export type ReportRange = { preset: ReportPreset } | { from: IsoDay; to: IsoDay } | { days: number };

export interface Period {
  from: IsoDay;
  to: IsoDay;
}

export const isPreset = (v: string): v is ReportPreset => REPORT_PRESETS.some((p) => p.value === v);
export const isCompareMode = (v: string): v is CompareMode => COMPARE_MODES.some((p) => p.value === v);

/** Days in a period, both ends included. */
export const periodDays = (p: Period) => diffDays(p.from, p.to) + 1;

/** Resolves a range against the store's today. Null when the range is malformed (from after to, bad days). */
export function resolveRange(range: ReportRange, today: IsoDay): Period | null {
  if ('days' in range) return Number.isInteger(range.days) && range.days >= 1 && range.days <= 731 ? { from: addDays(today, -(range.days - 1)), to: today } : null;
  if ('from' in range) return range.from && range.to && range.from <= range.to && periodDays(range) <= 731 ? { from: range.from, to: range.to } : null;
  switch (range.preset) {
    case '7d':
      return { from: addDays(today, -6), to: today };
    case '30d':
      return { from: addDays(today, -29), to: today };
    case '90d':
      return { from: addDays(today, -89), to: today };
    case '12m':
      return { from: addDays(yearEarlier(today), 1), to: today };
    case 'this_month':
      return { from: startOfMonth(today), to: today };
    case 'last_month': {
      const first = startOfMonth(addMonths(startOfMonth(today), -1));
      return { from: first, to: addDays(first, daysInMonth(first) - 1) };
    }
    case 'this_year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
}

/** Same calendar dates one year earlier (29 Feb becomes 28 Feb). */
function yearEarlier(day: IsoDay): IsoDay {
  const [y, m, d] = day.split('-');
  const year = String(Number(y) - 1).padStart(4, '0');
  const first = `${year}-${m}-01`;
  return `${year}-${m}-${String(Math.min(Number(d), daysInMonth(first))).padStart(2, '0')}`;
}

/** The period to compare with: the same number of days just before, or the same dates last year. */
export function comparePeriod(p: Period, mode: CompareMode): Period | null {
  if (mode === 'none') return null;
  if (mode === 'last_year') return { from: yearEarlier(p.from), to: yearEarlier(p.to) };
  const n = periodDays(p);
  return { from: addDays(p.from, -n), to: addDays(p.from, -1) };
}

/** First day of the bucket a day falls in: itself, its Monday, or the 1st of its month. */
export function bucketStart(day: IsoDay, group: RevenueGroup): IsoDay {
  if (group === 'week') return addDays(day, -weekdayMon(day));
  if (group === 'month') return startOfMonth(day);
  return day;
}

/**
 * Groups daily rows into weeks (Monday first) or months, keeping only the days inside the
 * period: a bucket cut by the period's edge starts or ends with it (`day`…`until`).
 */
export function groupRows<R extends { day: IsoDay }>(rows: R[], group: RevenueGroup, add: (into: R, row: R) => void): (R & { until: IsoDay })[] {
  const out: (R & { until: IsoDay })[] = [];
  for (const row of rows) {
    const key = bucketStart(row.day, group);
    const last = out.at(-1);
    if (last && bucketStart(last.day, group) === key) {
      add(last, row);
      last.until = row.day;
    } else out.push({ ...row, until: row.day });
  }
  return out;
}

/** Change from `previous` to `current` in basis points (1250 = +12.5%). Null when there's nothing to compare with. */
export function changeBp(current: number, previous: number | null | undefined): number | null {
  if (previous === null || previous === undefined) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) * 10_000) / Math.abs(previous));
}

/** Share of the available unit-days that were rented, in basis points, never above 100%. */
export const utilisationBp = (rentedDays: number, availableDays: number) => (availableDays > 0 ? Math.min(10_000, Math.round((rentedDays * 10_000) / availableDays)) : 0);

/** Days of [from, to] inside the period (0 when they don't meet). */
export function overlapDays(from: IsoDay, to: IsoDay, p: Period): number {
  const a = from > p.from ? from : p.from;
  const b = to < p.to ? to : p.to;
  return a > b ? 0 : diffDays(a, b) + 1;
}

/** "12.5%" from basis points, in the store locale. */
export const formatBp = (bp: number, locale?: string, digits = 1) => `${(bp / 100).toLocaleString(locale, { maximumFractionDigits: digits })}%`;

/* ---------- sales closed per person (D-207) ---------- */

export interface ClosedOrder {
  /** "Closed by" at checkout; absent = not assigned. */
  salesStaffId?: string;
  kind: 'sale' | 'rental';
  /** Checkout total, minor units. */
  value: number;
}

export interface CloserFigures {
  closedOrders: number;
  closedSales: number;
  closedRentals: number;
  closedValue: number;
  avgClosedValue: number;
  /** Share of the assigned value, in basis points. */
  closedShareBp: number;
}

export const NO_CLOSINGS: CloserFigures = { closedOrders: 0, closedSales: 0, closedRentals: 0, closedValue: 0, avgClosedValue: 0, closedShareBp: 0 };

/**
 * Orders closed per person. Unassigned orders are counted on their own and never credited to
 * anyone (D-207), so shares are of the assigned value only.
 */
export function closerStats(orders: readonly ClosedOrder[]) {
  const byStaff = new Map<string, CloserFigures>();
  let unassignedOrders = 0;
  let unassignedValue = 0;
  for (const o of orders) {
    if (!o.salesStaffId) {
      unassignedOrders += 1;
      unassignedValue += o.value;
      continue;
    }
    const f = byStaff.get(o.salesStaffId) ?? { ...NO_CLOSINGS };
    f.closedOrders += 1;
    if (o.kind === 'sale') f.closedSales += 1;
    else f.closedRentals += 1;
    f.closedValue += o.value;
    byStaff.set(o.salesStaffId, f);
  }
  const assignedValue = [...byStaff.values()].reduce((n, f) => n + f.closedValue, 0);
  for (const f of byStaff.values()) {
    f.avgClosedValue = Math.round(f.closedValue / f.closedOrders);
    f.closedShareBp = assignedValue > 0 ? Math.round((f.closedValue * 10_000) / assignedValue) : 0;
  }
  return { byStaff, assignedOrders: orders.length - unassignedOrders, assignedValue, unassignedOrders, unassignedValue };
}

/** Best closer first: value closed, then orders closed. */
export const byClosing = (a: Pick<CloserFigures, 'closedValue' | 'closedOrders'>, b: Pick<CloserFigures, 'closedValue' | 'closedOrders'>) =>
  b.closedValue - a.closedValue || b.closedOrders - a.closedOrders;
