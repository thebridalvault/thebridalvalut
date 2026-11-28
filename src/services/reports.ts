import type { CompareMode, ReportRange, RevenueGroup } from '@/lib/reports';
import { http } from './http';
import type { BalancesReport, ItemsReport, OverdueReport, RevenueReport, StaffReport } from './types';

/*
 * api-contract.md §3.9 GET /api/reports/[report] (Admin). Phase 4a added `revenue` (D-78);
 * Phase 9 adds items, balances, overdue and staff, comparison periods and CSV (D-203, D-204).
 * The server resolves presets against its own store-local today (D-93).
 */

export const REPORT_NAMES = ['revenue', 'items', 'balances', 'overdue', 'staff'] as const;
export type ReportName = (typeof REPORT_NAMES)[number];

/** `range` + optional comparison. Wire form: ?preset= | ?from&to | ?days=, &compare=previous|last_year|none. */
export type ReportQuery = ReportRange & { compare?: CompareMode };

export interface ReportsService {
  /** GET /api/reports/revenue: money taken by day, week or month, sales vs rentals (D-78, D-203). */
  revenue(query: ReportQuery & { group?: RevenueGroup }): Promise<RevenueReport>;
  /** GET /api/reports/items: rentals and sales per product and category, utilisation (D-203). */
  items(query: ReportQuery): Promise<ItemsReport>;
  /** GET /api/reports/balances: balances owed and deposits held, as of today. */
  balances(): Promise<BalancesReport>;
  /** GET /api/reports/overdue: items out past their end date, late fees in the period. */
  overdue(query: ReportQuery): Promise<OverdueReport>;
  /** GET /api/reports/staff: orders handled, pickups, returns and money taken per person. */
  staff(query: ReportQuery): Promise<StaffReport>;
  /**
   * GET /api/reports/[report]?…&format=csv → text/csv (UTF-8 with BOM, CRLF), named
   * `<report>-<from>-to-<to>.csv`. Columns: src/lib/report-csv.ts (D-204).
   */
  csv(report: ReportName, query: ReportQuery & { group?: RevenueGroup }): Promise<{ filename: string; text: string }>;
}

/** The query string the handlers read: the range flattened. */
export function reportParams(query: Partial<ReportQuery & { group: RevenueGroup }>): Record<string, string | number | undefined> {
  const q = query as Record<string, string | number | undefined>;
  return { preset: q.preset, from: q.from, to: q.to, days: q.days, compare: q.compare, group: q.group };
}

const liveReports: ReportsService = {
  revenue: (query) => http.get('/api/reports/revenue', reportParams(query)),
  items: (query) => http.get('/api/reports/items', reportParams(query)),
  balances: () => http.get('/api/reports/balances'),
  overdue: (query) => http.get('/api/reports/overdue', reportParams(query)),
  staff: (query) => http.get('/api/reports/staff', reportParams(query)),
  csv: async (report, query) => {
    const params = reportParams(query);
    // B7: the server names the file <report>-<from>-to-<to>.csv (G-12).
    const { text, filename } = await http.text(`/api/reports/${report}`, { ...params, format: 'csv' });
    return { filename: filename ?? `${report}.csv`, text };
  },
};

export const reports: ReportsService = liveReports;
