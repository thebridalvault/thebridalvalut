import type { BalancesReport, ItemsReport, OverdueReport, RevenueReport, StaffReport } from '@/services/types';
import { toMajorString } from './money';
import { changeBp } from './reports';

/*
 * CSV exports (Phase 9, D-204). One column definition per report, used by the report
 * route handlers (?format=csv), so the download matches the screen. RFC 4180 quoting, CRLF,
 * a UTF-8 BOM so spreadsheet apps read ₹ and accents, money as plain decimals in major units
 * with the currency in the header, dates as YYYY-MM-DD, percentages as plain numbers.
 * Text that a spreadsheet would run as a formula (= + - @) is prefixed with an apostrophe.
 */

export type Cell = string | number | null | undefined;

const FORMULA = /^[=+\-@\t\r]/;
const NUMBER = /^-?\d+(\.\d+)?$/;
const PHONE = /^\+[\d\s()-]+$/;

export function csvCell(v: Cell): string {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'number' ? String(v) : v;
  // Plain numbers (money as "-19.99") and phone numbers stay as they are; other text a spreadsheet would evaluate doesn't.
  if (typeof v === 'string' && FORMULA.test(s) && !NUMBER.test(s) && !PHONE.test(s)) s = `'${s}`;
  return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: Cell[][]): string {
  return `﻿${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

export interface CsvMoney {
  currency: string;
  minorDigits: number;
}

const pct = (bp: number | null) => (bp === null ? '' : (bp / 100).toFixed(1));

export function revenueCsv(r: RevenueReport, m: CsvMoney) {
  const money = (n: number) => toMajorString(n, m.minorDigits);
  const c = r.comparison;
  const header = ['Period start', 'Period end', `Sales (${m.currency})`, `Rentals and fees (${m.currency})`, `Total (${m.currency})`];
  if (c) header.push('Compared start', 'Compared end', `Compared total (${m.currency})`, 'Change %');
  const rows = r.rows.map((row, i) => {
    const total = row.sales + row.rentals;
    const out: Cell[] = [row.day, row.until ?? row.day, money(row.sales), money(row.rentals), money(total)];
    if (c) {
      const p = c.rows[i];
      const ptotal = p ? p.sales + p.rentals : null;
      out.push(p?.day ?? '', p ? (p.until ?? p.day) : '', ptotal === null ? '' : money(ptotal), pct(changeBp(total, ptotal)));
    }
    return out;
  });
  rows.push(['Total', '', money(r.totals.sales), money(r.totals.rentals), money(r.totals.total), ...(c ? [c.from, c.to, money(c.totals.total), pct(changeBp(r.totals.total, c.totals.total))] : [])]);
  return toCsv(header, rows);
}

export function itemsCsv(r: ItemsReport, m: CsvMoney) {
  const money = (n: number) => toMajorString(n, m.minorDigits);
  return toCsv(
    ['Product', 'SKU', 'Category', 'Status', 'Rentals', `Rental value (${m.currency})`, 'Rented unit-days', 'Available unit-days', 'Utilisation %', 'Units sold', `Sales (${m.currency})`, `Revenue (${m.currency})`],
    r.rows.map((x) => [x.name, x.sku, x.categoryName, x.status, x.rentals, money(x.rentalRevenue), x.rentedDays, x.availableDays, x.rentable ? pct(x.utilisationBp) : '', x.unitsSold, money(x.saleRevenue), money(x.revenue)])
  );
}

export function balancesCsv(r: BalancesReport, m: CsvMoney) {
  const money = (n: number) => toMajorString(n, m.minorDigits);
  const seen = new Map([...r.balances, ...r.deposits].map((b) => [b.id, b]));
  return toCsv(
    ['Booking', 'Customer', 'Phone', 'Status', 'Start', 'End', `Balance due (${m.currency})`, `Deposit held (${m.currency})`],
    [...seen.values()].map((b) => [b.bookingNumber, b.customerName, b.customerPhone, b.status, b.startDate, b.endDate, money(b.balanceDue), money(b.depositHeld)])
  );
}

export function overdueCsv(r: OverdueReport, m: CsvMoney) {
  const money = (n: number) => toMajorString(n, m.minorDigits);
  return toCsv(
    ['Booking', 'Customer', 'Phone', 'Due back', 'Days late', `Late fee so far (${m.currency})`, `Balance due (${m.currency})`, `Deposit held (${m.currency})`],
    r.overdue.map((o) => [o.booking.bookingNumber, o.booking.customerName, o.booking.customerPhone, o.dueDate, o.daysLate, money(o.lateFeeSoFar), money(o.booking.balanceDue), money(o.booking.depositHeld)])
  );
}

export function staffCsv(r: StaffReport, m: CsvMoney) {
  const money = (n: number | undefined) => (n === undefined ? '' : toMajorString(n, m.minorDigits));
  const rows: Cell[][] = r.rows.map((x) => [
    x.name, x.role, x.status,
    x.closedOrders, x.closedSales, x.closedRentals, money(x.closedValue), money(x.avgClosedValue), pct(x.closedShareBp), money(x.previousClosedValue),
    x.saleOrders, x.rentalOrders, x.ordersHandled, x.previousOrders, x.pickups, x.returns, money(x.takenIn),
  ]);
  // D-207: orders checked out without a "Closed by", never credited to anyone.
  const t = r.totals;
  rows.push(['Not assigned', '', '', t.unassignedOrders, '', '', money(t.unassignedValue), '', '', '', '', '', '', '', '', '', '']);
  return toCsv(
    [
      'Name', 'Role', 'Status',
      'Orders closed', 'Sales closed', 'Rentals closed', `Value closed (${m.currency})`, `Average order (${m.currency})`, 'Share of team (%)', `Value closed, compared period (${m.currency})`,
      'Sale orders rung up', 'Rental orders rung up', 'Orders handled', 'Orders, compared period', 'Pickups', 'Items checked in', `Taken in (${m.currency})`,
    ],
    rows
  );
}

export const csvFilename = (report: string, from?: string, to?: string) => (from && to ? `${report}-${from}-to-${to}.csv` : `${report}.csv`);
