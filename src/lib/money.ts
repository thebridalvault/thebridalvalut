import { DEPOSIT_OFFSET_METHOD } from './booking-constants';

/*
 * Money is integer minor units (CLAUDE.md). Currency and its minor digits come from
 * StoreSettings (`currency`, `currencyMinorDigits` in GET /api/settings/public), so
 * callers pass them in; nothing here assumes a default currency.
 */
export interface CurrencyFormat {
  currency: string;
  minorDigits: number;
  locale?: string;
}

const cache = new Map<string, Intl.NumberFormat>();

function formatter({ currency, minorDigits, locale }: CurrencyFormat, fractionDigits = minorDigits) {
  const key = `${locale ?? ''}|${currency}|${fractionDigits}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    });
    cache.set(key, f);
  }
  return f;
}

/** `wholeWithoutMinor`: whole amounts drop the zero minor part ("₹28,000" not "₹28,000.00"), for the kiosk (D-178). */
export function formatMoney(minor: number, format: CurrencyFormat, { wholeWithoutMinor = false }: { wholeWithoutMinor?: boolean } = {}): string {
  if (!Number.isInteger(minor)) throw new Error(`Money must be integer minor units, got ${minor}`);
  const unit = 10 ** format.minorDigits;
  return formatter(format, wholeWithoutMinor && minor % unit === 0 ? 0 : format.minorDigits).format(minor / unit);
}

/** Minor units as a plain decimal string in major units ("1234.50"), for CSV exports: no symbol, no grouping. */
export function toMajorString(minor: number, minorDigits: number): string {
  if (!Number.isInteger(minor)) throw new Error(`Money must be integer minor units, got ${minor}`);
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  if (minorDigits === 0) return `${sign}${abs}`;
  const unit = 10 ** minorDigits;
  return `${sign}${Math.floor(abs / unit)}.${String(abs % unit).padStart(minorDigits, '0')}`;
}

/** Splits `total` over `weights` in proportion, in whole units, summing exactly (largest remainder). */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((n, w) => n + w, 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const out = exact.map(Math.floor);
  let left = total - out.reduce((n, v) => n + v, 0);
  const order = exact.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i]! += 1;
    left -= 1;
  }
  return out;
}

/* ---------- invoice totals (Phase 9, D-198) ---------- */

/**
 * One priced line, however it was priced: the POS cart (src/lib/pricing.ts), a sale order's
 * snapshot or a booking line's snapshot (src/lib/invoice.ts). `total` is what the customer
 * pays for the line, tax included; `gross − discount (+ tax when added on top) = total`.
 */
export interface InvoiceLineAmounts {
  kind: 'sale' | 'rental';
  gross: number;
  discount: number;
  tax: number;
  total: number;
  /** Refundable security deposit for the line (all units). Never taxed or discounted. */
  deposit: number;
}

export type FeeKind = 'extension_fee' | 'late_fee' | 'damage_charge';

/** A charge added after checkout (extension, late return, damage). */
export interface InvoiceFee {
  kind: FeeKind;
  amount: number;
}

/** One ledger entry (payments are append-only, api-contract §1). Kinds match PaymentDTO.kind. */
export interface LedgerEntry {
  kind: 'sale' | 'rental' | 'deposit' | 'deposit_refund' | 'refund' | FeeKind;
  direction: 'in' | 'out';
  amount: number;
  method: string;
}

export interface InvoiceTotals {
  /** Σ gross, before discount. */
  subtotal: number;
  discount: number;
  /** Tax on the lines (inside `goodsTotal` when inclusive, added to it when exclusive). */
  tax: number;
  saleTotal: number;
  rentalTotal: number;
  /** Sales + rentals, tax included. */
  goodsTotal: number;
  fees: Record<'extension' | 'late' | 'damage', number>;
  feesTotal: number;
  /** Everything the customer owes: goods + fees. Deposit not included. */
  charges: number;
  depositDue: number;
  /** Money in for charges (any kind but deposits), before refunds. */
  received: number;
  refunded: number;
  /** received − refunded. */
  paid: number;
  depositTaken: number;
  /** Deposit still with the store: taken − every deposit refund entry (cash and offsets). */
  depositHeld: number;
  /** Deposit given back as money. */
  depositRefunded: number;
  /** Deposit kept to pay charges ("Deposit offset", D-151); the matching fee entry is in `received`. */
  depositApplied: number;
  /** charges − paid, never below zero; zero for a cancelled booking or a void order. */
  balanceDue: number;
  /** paid − charges when the customer paid more than is charged (e.g. before a refund). */
  credit: number;
}

const sumWhere = (entries: LedgerEntry[], test: (e: LedgerEntry) => boolean) => entries.reduce((n, e) => (test(e) ? n + e.amount : n), 0);

/**
 * THE invoice arithmetic (D-198): the POS cart, the printed invoice, the booking and order
 * balances and the reports all read their totals from here, so no two screens can disagree.
 * Pure integer maths; `closed` (cancelled booking, void order) zeroes the balance only.
 */
export function invoiceTotals({ lines, fees = [], payments = [], closed = false }: { lines: InvoiceLineAmounts[]; fees?: InvoiceFee[]; payments?: LedgerEntry[]; closed?: boolean }): InvoiceTotals {
  const of = (kind: 'sale' | 'rental') => lines.reduce((n, l) => (l.kind === kind ? n + l.total : n), 0);
  const fee = (kind: FeeKind) => fees.reduce((n, f) => (f.kind === kind ? n + f.amount : n), 0);
  const saleTotal = of('sale');
  const rentalTotal = of('rental');
  const goodsTotal = saleTotal + rentalTotal;
  const feeTotals = { extension: fee('extension_fee'), late: fee('late_fee'), damage: fee('damage_charge') };
  const feesTotal = feeTotals.extension + feeTotals.late + feeTotals.damage;
  const charges = goodsTotal + feesTotal;

  const received = sumWhere(payments, (p) => p.direction === 'in' && p.kind !== 'deposit');
  const refunded = sumWhere(payments, (p) => p.direction === 'out' && p.kind === 'refund');
  const paid = received - refunded;
  const depositTaken = sumWhere(payments, (p) => p.direction === 'in' && p.kind === 'deposit');
  const depositOut = sumWhere(payments, (p) => p.direction === 'out' && p.kind === 'deposit_refund');
  const depositApplied = sumWhere(payments, (p) => p.direction === 'out' && p.kind === 'deposit_refund' && p.method === DEPOSIT_OFFSET_METHOD);

  return {
    subtotal: lines.reduce((n, l) => n + l.gross, 0),
    discount: lines.reduce((n, l) => n + l.discount, 0),
    tax: lines.reduce((n, l) => n + l.tax, 0),
    saleTotal,
    rentalTotal,
    goodsTotal,
    fees: feeTotals,
    feesTotal,
    charges,
    depositDue: lines.reduce((n, l) => n + l.deposit, 0),
    received,
    refunded,
    paid,
    depositTaken,
    depositHeld: depositTaken - depositOut,
    depositRefunded: depositOut - depositApplied,
    depositApplied,
    balanceDue: closed ? 0 : Math.max(0, charges - paid),
    credit: Math.max(0, paid - charges),
  };
}
