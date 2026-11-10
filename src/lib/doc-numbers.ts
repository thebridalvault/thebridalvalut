/*
 * Document numbers (D-18, D-193). Three series, each from its own counter, never reused:
 *   sale invoices    TBV-2026-000123   StoreSettings.invoice.prefix
 *   bookings         BK-2026-000067    StoreSettings.invoice.bookingPrefix (a reference, not a bill)
 *   rental receipts  RCP-2026-000045   StoreSettings.invoice.receiptPrefix (one per payment event)
 * With `resetsYearly` each series restarts at 1 on 1 January and carries the year.
 */

export type DocSeries = 'invoice' | 'booking' | 'receipt';

export interface NumberingSettings {
  prefix: string;
  bookingPrefix: string;
  receiptPrefix: string;
  resetsYearly: boolean;
}

export const seriesPrefix = (s: NumberingSettings, series: DocSeries) => (series === 'invoice' ? s.prefix : series === 'booking' ? s.bookingPrefix : s.receiptPrefix);

export function docNumber(s: NumberingSettings, series: DocSeries, year: string, seq: number) {
  return `${seriesPrefix(s, series).toUpperCase()}-${s.resetsYearly ? `${year}-` : ''}${String(Math.max(0, Math.trunc(seq || 0))).padStart(6, '0')}`;
}
