import { diffDays, type IsoDay } from './day';

/*
 * Fee maths after the sale (Phase 7): late fees, extension fees and the deposit refund
 * suggestion. Pure and client-safe, used by the return and extend screens for live figures
 * and by the handlers, which re-compute everything (like src/lib/pricing.ts, D-122).
 * Money is integer minor units; days are inclusive store-local days.
 */

export interface LateFeeRule {
  type: 'per_day_flat' | 'per_day_percent';
  /** per_day_flat: minor units per late day · per_day_percent: basis points of the rental price per late day. */
  value: number;
  graceDays: number;
}

/** What a fee needs from a booking line (snapshotted at booking time, E7). */
export interface FeeLine {
  unitPrice: number;
  qty: number;
  /** D-154: how unitPrice was quoted, and the days it was booked for. */
  priceUnit: 'per_rental' | 'per_day';
  rentalDays: number;
  endDate: IsoDay;
}

/** Days after the end date. A return on the end date is on time. */
export const lateDays = (endDate: IsoDay, returnDate: IsoDay) => Math.max(0, diffDays(endDate, returnDate));

/** Late days the fee is charged for, after the grace days. */
export const billableLateDays = (late: number, rule: Pick<LateFeeRule, 'graceDays'>) => Math.max(0, late - rule.graceDays);

/**
 * Late fee for one line (D-147): charged per item that comes back late. Flat = the fee per
 * billable day; percent = that share of the line's rental price (unit price × qty) per day.
 */
export function lateFeeFor(line: Pick<FeeLine, 'unitPrice' | 'qty' | 'endDate'>, returnDate: IsoDay, rule: LateFeeRule) {
  const late = lateDays(line.endDate, returnDate);
  const billable = billableLateDays(late, rule);
  const perDay = rule.type === 'per_day_flat' ? rule.value : Math.round((line.unitPrice * line.qty * rule.value) / 10_000);
  return { lateDays: late, billableDays: billable, perDay, fee: perDay * billable };
}

/**
 * Extension fee for one line (OQ-19): the snapshot daily rate × extra days. A per-rental price
 * is spread over the days it was booked for (pro rata, rounded to the minor unit).
 */
export function extensionFeeFor(line: Pick<FeeLine, 'unitPrice' | 'qty' | 'priceUnit' | 'rentalDays'>, extraDays: number) {
  if (extraDays <= 0) return 0;
  if (line.priceUnit === 'per_day') return line.unitPrice * line.qty * extraDays;
  return Math.round((line.unitPrice * line.qty * extraDays) / Math.max(1, line.rentalDays));
}

export interface DepositSuggestion {
  /** Deposit that belongs to the items coming back now (all of it on the last return). */
  refundable: number;
  /** Late fees + damage charges on this return. */
  charges: number;
  /** refundable − charges, never below zero (OQ-21: fees are netted from the deposit). */
  suggested: number;
  /** Charges the deposit doesn't cover: the customer pays these. */
  owed: number;
}

/**
 * The deposit refund calculator: deposit minus fees minus damage charges. On a partial return
 * only the returned items' deposits are refundable; the rest stays held for the items still out.
 */
export function suggestDepositRefund({ held, returnedDeposit, finalReturn, charges }: { held: number; returnedDeposit: number; finalReturn: boolean; charges: number }): DepositSuggestion {
  const refundable = Math.max(0, finalReturn ? held : Math.min(held, returnedDeposit));
  return { refundable, charges, suggested: Math.max(0, refundable - charges), owed: Math.max(0, charges - refundable) };
}

/**
 * How a return's money lands in the append-only ledger (D-151). Of the refundable deposit,
 * `refund` goes back to the customer; what's left of it pays the charges ("deposit offset":
 * an out entry on the deposit and an in entry on the fee, no cash moves). Charges still
 * unpaid after that are owed.
 */
export function settleReturn({ refundable, charges, refund }: { refundable: number; charges: number; refund: number }) {
  const offset = Math.min(Math.max(0, refundable - refund), charges);
  return { refund, offset, owed: charges - offset, keptAsDeposit: Math.max(0, refundable - refund - offset) };
}
