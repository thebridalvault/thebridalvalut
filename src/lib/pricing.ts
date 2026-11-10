import { diffDays, type IsoDay } from './day';

/*
 * Cart pricing (D-122). Pure integer maths in minor units, shared by the POS register (live
 * totals) and the checkout handler (the mock today, the route handler later), so the screen
 * and the order never disagree. Every rate comes from StoreSettings; nothing is hard-coded.
 *
 *   line gross    sale: salePrice × qty · rental: rentalPrice × qty (× rental days if per day)
 *   discount      one cart discount, split over lines in proportion to gross (largest remainder)
 *   tax           default rate on (gross − discount); inclusive = already inside, exclusive = on top
 *   deposit       never taxed, never discounted; the product's own deposit wins over the store rule
 */

export type TaxMode = 'inclusive' | 'exclusive' | 'none';

export interface PricingSettings {
  tax: { mode: TaxMode; rates: { id: string; label: string; percentBp: number }[]; defaultRateId: string };
  rental: {
    defaultBufferDays: number;
    depositRule: { type: 'flat' | 'percent' | 'per_product'; value: number };
    minAdvanceBp?: number;
  };
}

export interface PricedProduct {
  salePrice?: number;
  rentalPrice?: number;
  rentalPriceUnit: 'per_rental' | 'per_day';
  depositAmount?: number;
  bufferDays?: number;
}

export interface PriceableLine {
  type: 'sale' | 'rental';
  qty: number;
  startDate?: IsoDay | null;
  endDate?: IsoDay | null;
  product: PricedProduct;
}

/** `value` is minor units for an amount, basis points for a percentage. */
export type CartDiscount = { type: 'amount'; value: number } | { type: 'percent'; value: number };

export interface PricedLine {
  /** Null for a rental line without dates yet. */
  gross: number | null;
  discount: number;
  net: number;
  tax: number;
  /** What the customer pays for the line, tax included. */
  total: number;
  deposit: number;
  rentalDays?: number;
}

export interface CartTotals {
  lines: PricedLine[];
  /** Σ gross, before discount. */
  subtotal: number;
  discount: number;
  tax: number;
  /** Amount due for goods and rentals, tax included. Deposit not included. */
  total: number;
  saleTotal: number;
  rentalTotal: number;
  /** Refundable security deposit, shown and collected separately. */
  depositDue: number;
  /** Least that must be paid now: sales in full (OQ-36) plus the minimum rental advance (OQ-14). */
  minPayNow: number;
  taxMode: TaxMode;
  taxRate: { label: string; percentBp: number } | null;
  /** Every rental line has dates, so the totals are final. */
  priced: boolean;
}

/** Inclusive: a 5-day rental runs day 1 to day 5 (booking-state-machine §1). */
export const rentalDays = (start: IsoDay, end: IsoDay) => diffDays(start, end) + 1;

/** The buffer a new booking line snapshots (G14). */
export const bufferFor = (p: Pick<PricedProduct, 'bufferDays'>, s: Pick<PricingSettings, 'rental'>) => p.bufferDays ?? s.rental.defaultBufferDays;

export function lineGross(line: PriceableLine): number | null {
  const { product: p, qty } = line;
  if (line.type === 'sale') return (p.salePrice ?? 0) * qty;
  if (!line.startDate || !line.endDate) return null;
  const unit = p.rentalPrice ?? 0;
  return p.rentalPriceUnit === 'per_day' ? unit * rentalDays(line.startDate, line.endDate) * qty : unit * qty;
}

/** Deposit for the whole line (all units). Sales carry none. */
export function lineDeposit(line: PriceableLine, settings: Pick<PricingSettings, 'rental'>, gross: number | null): number {
  if (line.type === 'sale') return 0;
  if (line.product.depositAmount !== undefined) return line.product.depositAmount * line.qty;
  const rule = settings.rental.depositRule;
  if (rule.type === 'flat') return rule.value * line.qty;
  if (rule.type === 'percent') return gross === null ? 0 : Math.round((gross * rule.value) / 10_000);
  return 0;
}

export function discountAmount(discount: CartDiscount | null | undefined, subtotal: number): number {
  if (!discount || subtotal <= 0) return 0;
  const raw = discount.type === 'amount' ? discount.value : Math.round((subtotal * discount.value) / 10_000);
  return Math.min(subtotal, Math.max(0, raw));
}

/** Most a Staff member may discount: StoreSettings.staffMaxDiscountPercent of the subtotal (OQ-15). */
export const staffDiscountLimit = (subtotal: number, maxPercent: number) => Math.floor((subtotal * maxPercent) / 100);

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

export function taxOn(amount: number, percentBp: number, mode: TaxMode): { tax: number; total: number } {
  if (mode === 'none' || percentBp <= 0) return { tax: 0, total: amount };
  if (mode === 'inclusive') return { tax: amount - Math.round((amount * 10_000) / (10_000 + percentBp)), total: amount };
  const tax = Math.round((amount * percentBp) / 10_000);
  return { tax, total: amount + tax };
}

/**
 * `lineDiscounts` prices a checkout as submitted: each line's share as sent (capped at its
 * gross) instead of splitting a cart discount again.
 */
export function priceCart(lines: PriceableLine[], settings: PricingSettings, discount?: CartDiscount | null, { lineDiscounts }: { lineDiscounts?: number[] } = {}): CartTotals {
  const gross = lines.map(lineGross);
  const subtotal = gross.reduce<number>((n, g) => n + (g ?? 0), 0);
  const shares = lineDiscounts
    ? lines.map((_, i) => Math.min(Math.max(0, lineDiscounts[i] ?? 0), gross[i] ?? 0))
    : allocate(discountAmount(discount, subtotal), gross.map((g) => g ?? 0));
  const discountTotal = shares.reduce((n, d) => n + d, 0);
  const rate = settings.tax.mode === 'none' ? null : (settings.tax.rates.find((r) => r.id === settings.tax.defaultRateId) ?? null);
  const priced: PricedLine[] = lines.map((line, i) => {
    const g = gross[i] ?? null;
    const net = (g ?? 0) - shares[i]!;
    const { tax, total } = taxOn(net, rate?.percentBp ?? 0, settings.tax.mode);
    return {
      gross: g,
      discount: shares[i]!,
      net,
      tax,
      total,
      deposit: lineDeposit(line, settings, g),
      ...(line.type === 'rental' && line.startDate && line.endDate ? { rentalDays: rentalDays(line.startDate, line.endDate) } : {}),
    };
  });
  const sumWhere = (type: 'sale' | 'rental') => priced.reduce((n, l, i) => (lines[i]!.type === type ? n + l.total : n), 0);
  const saleTotal = sumWhere('sale');
  const rentalTotal = sumWhere('rental');
  return {
    lines: priced,
    subtotal,
    discount: discountTotal,
    tax: priced.reduce((n, l) => n + l.tax, 0),
    total: saleTotal + rentalTotal,
    saleTotal,
    rentalTotal,
    depositDue: priced.reduce((n, l) => n + l.deposit, 0),
    minPayNow: saleTotal + Math.ceil((rentalTotal * (settings.rental.minAdvanceBp ?? 0)) / 10_000),
    taxMode: settings.tax.mode,
    taxRate: rate ? { label: rate.label, percentBp: rate.percentBp } : null,
    priced: gross.every((g) => g !== null),
  };
}

export interface Tender {
  method: string;
  amount: number;
}

/**
 * Turns what the customer hands over into payment records: sales first, then the deposit
 * (when collected now), then the rental. One tender can cover several kinds.
 */
export function allocatePayments(tenders: Tender[], due: { sale: number; deposit: number; rental: number }) {
  const buckets: { kind: 'sale' | 'deposit' | 'rental'; left: number }[] = [
    { kind: 'sale', left: due.sale },
    { kind: 'deposit', left: due.deposit },
    { kind: 'rental', left: due.rental },
  ];
  const out: { kind: 'sale' | 'deposit' | 'rental'; method: string; amount: number }[] = [];
  for (const t of tenders) {
    let rest = t.amount;
    for (const b of buckets) {
      if (rest <= 0) break;
      const take = Math.min(rest, b.left);
      if (take <= 0) continue;
      b.left -= take;
      rest -= take;
      const same = out.find((p) => p.kind === b.kind && p.method === t.method);
      if (same) same.amount += take;
      else out.push({ kind: b.kind, method: t.method, amount: take });
    }
  }
  return out;
}

/** Payment methods are labels in settings (OQ-05); "Cash" is the one that gives change (D-126). */
export const isCashMethod = (method: string) => method.trim().toLowerCase() === 'cash';
