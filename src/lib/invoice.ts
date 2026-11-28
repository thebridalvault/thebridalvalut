import type { BookingDTO, BookingLineDTO, OrderDTO, PaymentDTO, ReturnRecordDTO } from '@/services/types';
import type { IsoDay } from './day';
import { allocate, invoiceTotals, type InvoiceFee, type InvoiceLineAmounts, type InvoiceTotals } from './money';

/*
 * Invoice models (Phase 9, D-198, D-199). Pure: they turn what an order or a booking snapshotted
 * at checkout (prices, discount, tax, deposit, buffer) plus its append-only payments into the
 * one shape every printed document renders, A4 or 80 mm. The arithmetic is invoiceTotals()
 * (src/lib/money.ts); nothing here reads current settings for prices or tax, so a reprint
 * years later shows what was charged.
 */

type OrderTotals = OrderDTO['totals'];

/**
 * Was tax inside the price or added on top when this order was priced? Read from the snapshot
 * (total = subtotal − discount means inclusive), not from today's settings, so changing the tax
 * mode later never rewrites old invoices. Null when no tax was charged.
 */
export function taxIncludedIn(totals: Pick<OrderTotals, 'subtotal' | 'discount' | 'tax' | 'total'> | undefined): boolean | null {
  if (!totals || totals.tax <= 0) return null;
  return totals.total === totals.subtotal - totals.discount;
}

/** Rental charge before discount, from the line's snapshot (D-154). */
export const rentalLineGross = (l: Pick<BookingLineDTO, 'unitPrice' | 'qty' | 'priceUnit' | 'rentalDays'>) => l.unitPrice * l.qty * (l.priceUnit === 'per_day' ? l.rentalDays : 1);

/** A sale order's lines as priced amounts: each line kept its discount and tax at checkout. */
export function saleLineAmounts(lines: OrderDTO['saleLines'], totals: OrderTotals | undefined): InvoiceLineAmounts[] {
  const added = taxIncludedIn(totals) === false;
  return lines.map((l) => {
    const gross = l.unitPrice * l.qty;
    return { kind: 'sale', gross, discount: l.discount, tax: l.tax, total: gross - l.discount + (added ? l.tax : 0), deposit: 0 };
  });
}

/**
 * A booking's lines as priced amounts. Each line snapshotted its total (`lineTotal`, after
 * discount, tax included) and deposit; the rental order snapshotted the tax, which is spread
 * over the lines in proportion (largest remainder, so the sum is exact). The discount is what
 * the gross loses on the way to the net, so gross − discount (+ tax added) = total on every line.
 */
export function rentalLineAmounts(lines: BookingLineDTO[], totals: OrderTotals | undefined): InvoiceLineAmounts[] {
  const included = taxIncludedIn(totals);
  const taxes = allocate(totals?.tax ?? 0, lines.map((l) => l.lineTotal));
  return lines.map((l, i) => {
    const tax = included === null ? 0 : taxes[i]!;
    const net = included === false ? l.lineTotal - tax : l.lineTotal;
    const gross = Math.max(rentalLineGross(l), net);
    return { kind: 'rental', gross, discount: gross - net, tax, total: l.lineTotal, deposit: l.depositAmount };
  });
}

/** Charges added after checkout, one row each, in the order they happened. */
export function bookingFees(b: Pick<BookingDTO, 'extensions' | 'lines'>, returns: Pick<ReturnRecordDTO, 'lineIndex' | 'returnDate' | 'lateDays' | 'lateFee' | 'damageCharge'>[]): (InvoiceFee & { label: string; day?: IsoDay; lineName?: string; lateDays?: number })[] {
  const out: (InvoiceFee & { label: string; day?: IsoDay; lineName?: string; lateDays?: number })[] = [];
  for (const e of b.extensions) if (e.fee > 0) out.push({ kind: 'extension_fee', amount: e.fee, label: 'Extension', day: e.toEnd });
  for (const r of returns) {
    const lineName = b.lines[r.lineIndex]?.name;
    if (r.lateFee > 0) out.push({ kind: 'late_fee', amount: r.lateFee, label: 'Late return', day: r.returnDate, lineName, lateDays: r.lateDays });
    if (r.damageCharge > 0) out.push({ kind: 'damage_charge', amount: r.damageCharge, label: 'Damage', day: r.returnDate, lineName });
  }
  return out;
}

export interface InvoiceStore {
  storeName: string;
  address: string;
  phone: string;
  email: string;
  taxId?: string;
}

export interface InvoiceLine extends InvoiceLineAmounts {
  name: string;
  qty: number;
  unitPrice: number;
  /* Rental lines only. */
  priceUnit?: 'per_rental' | 'per_day';
  rentalDays?: number;
  startDate?: IsoDay;
  endDate?: IsoDay;
  /** Last cleaning day (endDate + buffer): the piece is blocked until then. */
  blockedUntil?: IsoDay;
  returned?: boolean;
}

export interface InvoiceModel {
  kind: 'sale' | 'rental';
  /** Rental with nothing received yet: a booking slip, not a bill (D-192). */
  isSlip: boolean;
  number: string;
  issuedAt: string;
  status: string;
  /** Cancelled booking or void order: printed with a banner, balance zero. */
  closed: boolean;
  customer?: { name: string; phone?: string; email?: string };
  servedBy?: string;
  lines: InvoiceLine[];
  fees: ReturnType<typeof bookingFees>;
  totals: InvoiceTotals;
  /** See taxIncludedIn. */
  taxIncluded: boolean | null;
  payments: PaymentDTO[];
}

/** A sale order's invoice (TBV-…). Sales are paid in full at checkout (OQ-36). */
export function saleInvoice(order: OrderDTO, payments: PaymentDTO[]): InvoiceModel {
  const amounts = saleLineAmounts(order.saleLines, order.totals);
  const closed = order.status === 'void';
  return {
    kind: 'sale',
    isSlip: false,
    number: order.number,
    issuedAt: order.createdAt,
    status: order.status,
    closed,
    customer: order.customer && { name: order.customer.name, phone: order.customer.phone, email: order.customer.email },
    servedBy: order.createdBy.name,
    lines: order.saleLines.map((l, i) => ({ ...amounts[i]!, name: l.name, qty: l.qty, unitPrice: l.unitPrice })),
    fees: [],
    totals: invoiceTotals({ lines: amounts, payments, closed }),
    taxIncluded: taxIncludedIn(order.totals),
    payments,
  };
}

/**
 * A booking's rental invoice (BK-…): every line with its dates, every charge since, every
 * payment with its receipt number, the deposit apart. The rental order supplies the snapshot
 * discount and tax; without it (an old order) lines show their totals with no tax split.
 */
export function rentalInvoice(booking: BookingDTO, payments: PaymentDTO[], returns: ReturnRecordDTO[], order?: Pick<OrderDTO, 'totals' | 'createdBy'>): InvoiceModel {
  const amounts = rentalLineAmounts(booking.lines, order?.totals);
  const fees = bookingFees(booking, returns);
  const closed = booking.status === 'cancelled';
  const totals = invoiceTotals({ lines: amounts, fees, payments, closed });
  return {
    kind: 'rental',
    isSlip: totals.received === 0 && totals.depositTaken === 0,
    number: booking.bookingNumber,
    issuedAt: booking.createdAt,
    status: booking.status,
    closed,
    customer: { name: booking.customer.name, phone: booking.customer.phone, email: booking.customer.email },
    servedBy: order?.createdBy.name,
    lines: booking.lines.map((l, i) => ({
      ...amounts[i]!,
      name: l.name,
      qty: l.qty,
      unitPrice: l.unitPrice,
      priceUnit: l.priceUnit,
      rentalDays: l.rentalDays,
      startDate: l.startDate,
      endDate: l.endDate,
      blockedUntil: l.blockedUntil,
      returned: Boolean(l.returnedAt),
    })),
    fees,
    totals,
    taxIncluded: taxIncludedIn(order?.totals),
    payments: [...payments].sort((a, b) => a.at.localeCompare(b.at)),
  };
}
