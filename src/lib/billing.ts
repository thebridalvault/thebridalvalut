import type { BookingDTO, OrderDTO, PaymentDTO, ReturnRecordDTO } from '@/services/types';
import { dateToDay, diffDays, formatDayLabel, toStoreDay, type IsoDay } from './dates';
import { rentalInvoice, saleInvoice } from './invoice';
import { formatMoney as formatMinor, type InvoiceTotals } from './money';
import { billableLateDays, lateDays, lateFeeFor, type LateFeeRule } from './rental-fees';

/*
 * The one place amounts are worked out for a customer (WhatsApp plan §2). Checkout, the invoice
 * and the POS read invoiceTotals() (src/lib/money.ts) and the return screen reads the fee maths
 * (src/lib/rental-fees.ts); this module composes those, adds the "as of today" late fees for items
 * still out, and formats amounts and days with the store's currency, locale and timezone. It adds
 * no arithmetic of its own, so a WhatsApp message, the PDF and the screens can't disagree.
 * Pure and client-safe; money is integer minor units, days are store-local whole days.
 */

export { invoiceTotals, type InvoiceTotals } from './money';
export { billableLateDays, extensionFeeFor, lateDays, lateFeeFor, settleReturn, suggestDepositRefund, type LateFeeRule } from './rental-fees';

/** What the amounts need from StoreSettings. */
export interface BillingSettings {
  currency: string;
  currencyMinorDigits: number;
  locale: string;
  timezone: string;
  rental: { lateFee: LateFeeRule };
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A store-local day from a day string, a stored UTC-midnight Date (`day: true`) or an instant. */
export function storeDayOf(at: IsoDay | Date | string, timezone: string, opts: { day?: boolean } = {}): IsoDay {
  if (typeof at === 'string') return DAY_RE.test(at) ? at : toStoreDay(new Date(at), timezone);
  return opts.day ? dateToDay(at) : toStoreDay(at, timezone);
}

export interface LateFee {
  /** Whole store-local days after the due day (returning on the due day is on time). */
  daysLate: number;
  /** daysLate minus the grace days, never below zero: the days the fee is charged for. */
  billableDays: number;
  perDay: number;
  fee: number;
}

/**
 * Late fee for one due day: counted in whole days in the store timezone, from the return (or, for
 * items still out, `asOf`). A flat per-day amount; a percent rule is per line (computeBookingTotals).
 */
export function computeLateFee({
  dueDate,
  returnedAt,
  asOf,
  lateFeePerDay,
  graceDays,
  timezone,
}: {
  dueDate: IsoDay;
  returnedAt?: IsoDay | Date | string;
  asOf?: Date;
  lateFeePerDay: number;
  graceDays: number;
  timezone: string;
}): LateFee {
  const until = returnedAt !== undefined ? storeDayOf(returnedAt, timezone) : storeDayOf(asOf ?? new Date(), timezone);
  const daysLate = lateDays(dueDate, until);
  const billableDays = billableLateDays(daysLate, { graceDays });
  return { daysLate, billableDays, perDay: lateFeePerDay, fee: lateFeePerDay * billableDays };
}

export interface BookingTotals {
  subtotal: number;
  discount: number;
  tax: number;
  /** Everything charged so far: rent + extension, late and damage fees already on the booking. */
  total: number;
  /** From the payments ledger: money in for charges minus refunds. */
  paid: number;
  balanceDue: number;
  depositDue: number;
  /** Deposit still with the store. */
  depositHeld: number;
  depositRefunded: number;
  /** Items still out: the due day (latest end among them) and days late as of `asOf`. */
  dueDate?: IsoDay;
  lateDays: number;
  /** Per day across the items that are late now (a percent rule differs per item). */
  lateFeePerDay: number;
  /** Late fees building up on items still out, not yet charged (charged at return). */
  lateFeesAccrued: number;
  /** Late fees already charged at a return. */
  lateFeesCharged: number;
  damageCharges: number;
  /** What the deposit would give back if everything owed were taken from it first (D-196). */
  depositToRefund: number;
  /** balanceDue + lateFeesAccrued: what settles the booking today. */
  totalDueNow: number;
  /** The underlying invoice totals, for callers that need a figure not listed here. */
  invoice: InvoiceTotals;
}

/**
 * A booking's amounts as of `asOf`, from the same model the printed invoice uses (rentalInvoice)
 * plus the late fees accruing on lines still out. Pass every payment and return record.
 */
export function computeBookingTotals({
  booking,
  payments,
  returns,
  order,
  settings,
  asOf = new Date(),
}: {
  booking: BookingDTO;
  payments: PaymentDTO[];
  returns: ReturnRecordDTO[];
  order?: Pick<OrderDTO, 'totals' | 'createdBy'>;
  settings: Pick<BillingSettings, 'timezone' | 'rental'>;
  asOf?: Date;
}): BookingTotals {
  const t = rentalInvoice(booking, payments, returns, order).totals;
  const today = toStoreDay(asOf, settings.timezone);
  const rule = settings.rental.lateFee;
  // Only items the customer has: a reserved booking isn't late, a cancelled one owes nothing more.
  const open = booking.status === 'picked_up' ? booking.lines.filter((l) => !l.returnedAt) : [];
  const dueDate = open.length ? open.reduce((m, l) => (l.endDate > m ? l.endDate : m), open[0]!.endDate) : undefined;
  let perDay = 0;
  let accrued = 0;
  for (const l of open) {
    const f = lateFeeFor(l, today, rule);
    if (f.lateDays > 0) perDay += f.perDay;
    accrued += f.fee;
  }
  const totalDueNow = t.balanceDue + accrued;
  return {
    subtotal: t.subtotal,
    discount: t.discount,
    tax: t.tax,
    total: t.charges,
    paid: t.paid,
    balanceDue: t.balanceDue,
    depositDue: t.depositDue,
    depositHeld: t.depositHeld,
    depositRefunded: t.depositRefunded,
    dueDate,
    lateDays: dueDate ? lateDays(dueDate, today) : 0,
    lateFeePerDay: perDay,
    lateFeesAccrued: accrued,
    lateFeesCharged: t.fees.late,
    damageCharges: t.fees.damage,
    depositToRefund: Math.max(0, t.depositHeld - totalDueNow),
    totalDueNow,
    invoice: t,
  };
}

/** A sale order's amounts, exactly as its invoice prints them. */
export function computeOrderTotals(order: OrderDTO, payments: PaymentDTO[]): InvoiceTotals {
  return saleInvoice(order, payments).totals;
}

/** The late fee per day a customer is quoted for a booking before it is late (all its lines). */
export function quotedLateFeePerDay(lines: Pick<BookingDTO['lines'][number], 'unitPrice' | 'qty' | 'endDate'>[], rule: LateFeeRule): number {
  return lines.reduce((n, l) => n + lateFeeFor(l, l.endDate, rule).perDay, 0);
}

/** Days from `from` to `to` (store days). */
export const daysBetween = (from: IsoDay, to: IsoDay) => diffDays(from, to);

/** Minor units in the store currency and locale ("₹2,500.00"). */
export function formatMoney(minor: number, settings: Pick<BillingSettings, 'currency' | 'currencyMinorDigits' | 'locale'>): string {
  return formatMinor(minor, { currency: settings.currency, minorDigits: settings.currencyMinorDigits, locale: settings.locale });
}

/** A day (or an instant, read in the store timezone) as "12 Dec 2026" in the store locale. */
export function formatDate(at: IsoDay | Date | string, settings: Pick<BillingSettings, 'locale' | 'timezone'>, opts: { day?: boolean } = {}): string {
  return formatDayLabel(storeDayOf(at, settings.timezone, opts), { day: 'numeric', month: 'short', year: 'numeric' }, settings.locale);
}
