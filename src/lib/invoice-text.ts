import type { BookingDTO, PaymentDTO, PaymentKind } from '@/services/types';
import { balanceDueWhen, DEPOSIT_OFFSET_METHOD } from './booking-constants';
import type { InvoiceModel } from './invoice';

/*
 * The words on the customer's paper (D-199), shared by the HTML template the browser prints
 * (src/components/print/Invoice.tsx) and the PDF the server renders (src/server/invoice-pdf.tsx,
 * D-334), so both say the same thing. Pure: money arrives already formatted.
 */

export const PAYMENT_KIND_LABEL: Record<PaymentKind, string> = {
  sale: 'Sale',
  rental: 'Rental',
  deposit: 'Deposit taken',
  deposit_refund: 'Deposit refunded',
  refund: 'Refund',
  late_fee: 'Late fee',
  damage_charge: 'Damage charge',
  extension_fee: 'Extension fee',
};

export const STATUS_WORDS: Record<string, string> = {
  paid: 'Paid',
  open: 'Unpaid',
  partially_paid: 'Part paid',
  void: 'Void',
  reserved: 'Reserved',
  picked_up: 'Picked up',
  returned: 'Returned',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

/** Title in words: what this paper is (D-192: a rental with nothing paid is a slip, not a bill). */
export function documentTitle(m: Pick<InvoiceModel, 'kind' | 'isSlip'>) {
  return m.kind === 'sale' ? 'Sale invoice' : m.isSlip ? 'Booking slip' : 'Rental invoice';
}

export function paymentLabel(p: Pick<PaymentDTO, 'kind' | 'method'>) {
  if (p.method === DEPOSIT_OFFSET_METHOD) return p.kind === 'deposit_refund' ? 'Kept from deposit' : `${PAYMENT_KIND_LABEL[p.kind]} (from deposit)`;
  return PAYMENT_KIND_LABEL[p.kind];
}

export type DocRow = [label: string, value: string, emphasis?: 'strong' | 'grand'];

/** Rows of the totals block. Lines that are zero are left out. */
export function totalRows(m: InvoiceModel, settings: { rental: { requireFullPaymentAtPickup: boolean } }, money: (minor: number) => string): DocRow[] {
  const t = m.totals;
  const mixed = t.saleTotal > 0 && t.rentalTotal > 0;
  const rows: DocRow[] = [['Subtotal', money(t.subtotal)]];
  if (t.discount > 0) rows.push(['Discount', `−${money(t.discount)}`]);
  if (t.tax > 0 && m.taxIncluded !== false) rows.push(['Tax included', money(t.tax)]);
  if (t.tax > 0 && m.taxIncluded === false) rows.push(['Tax', money(t.tax)]);
  if (mixed) rows.push(['Sales', money(t.saleTotal)], ['Rentals', money(t.rentalTotal)]);
  if (t.fees.extension > 0) rows.push(['Extension fees', money(t.fees.extension)]);
  if (t.fees.late > 0) rows.push(['Late fees', money(t.fees.late)]);
  if (t.fees.damage > 0) rows.push(['Damage charges', money(t.fees.damage)]);
  rows.push(['Total', money(t.charges), 'strong']);
  rows.push(['Paid', money(t.received)]);
  if (t.refunded > 0) rows.push(['Refunded', `−${money(t.refunded)}`]);
  if (m.closed) rows.push([m.kind === 'sale' ? 'Void, nothing due' : 'Cancelled, nothing due', money(0), 'grand']);
  else if (t.balanceDue > 0) rows.push([m.kind === 'rental' && m.status === 'reserved' ? `Balance due ${balanceDueWhen(settings.rental.requireFullPaymentAtPickup)}` : 'Balance due', money(t.balanceDue), 'grand']);
  else rows.push(['Paid in full', money(0), 'grand']);
  if (t.credit > 0) rows.push(['In credit', money(t.credit)]);
  return rows;
}

/** The deposit, apart from the bill: due, taken, given back, kept for charges, still held. */
export function depositRows(m: InvoiceModel, money: (minor: number) => string): DocRow[] {
  const t = m.totals;
  if (t.depositDue === 0 && t.depositTaken === 0) return [];
  const rows: DocRow[] = [['Deposit due', money(t.depositDue)], ['Received', money(t.depositTaken)]];
  if (t.depositRefunded > 0) rows.push(['Refunded', `−${money(t.depositRefunded)}`]);
  if (t.depositApplied > 0) rows.push(['Kept for charges', `−${money(t.depositApplied)}`]);
  rows.push([t.depositTaken === 0 ? `Due ${m.status === 'reserved' ? 'at pickup' : 'now'}` : 'Held now', money(t.depositTaken === 0 ? t.depositDue : t.depositHeld), 'strong']);
  return rows;
}

/** Where a booking stands on a receipt: everything charged, paid, still due, and the deposit. */
export function bookingPositionRows(
  b: Pick<BookingDTO, 'rentalTotal' | 'extensionFees' | 'lateFees' | 'damageCharges' | 'paid' | 'balanceDue' | 'status' | 'depositDue' | 'depositHeld'>,
  settings: { rental: { requireFullPaymentAtPickup: boolean } },
  money: (minor: number) => string
): [string, string, boolean?][] {
  const charges = b.rentalTotal + b.extensionFees + b.lateFees + b.damageCharges;
  return [
    ['Rent', money(b.rentalTotal)],
    ...(b.extensionFees > 0 ? [['Extension fees', money(b.extensionFees)] as [string, string]] : []),
    ...(b.lateFees > 0 ? [['Late fees', money(b.lateFees)] as [string, string]] : []),
    ...(b.damageCharges > 0 ? [['Damage charges', money(b.damageCharges)] as [string, string]] : []),
    ...(charges !== b.rentalTotal ? [['Total charges', money(charges), true] as [string, string, boolean]] : []),
    ['Paid to date', money(b.paid)],
    [b.balanceDue > 0 && b.status === 'reserved' ? `Balance due ${balanceDueWhen(settings.rental.requireFullPaymentAtPickup)}` : 'Balance due', money(b.balanceDue), true],
    ...(b.depositDue > 0 ? [[b.depositHeld > 0 ? 'Security deposit held (refundable)' : 'Security deposit due at pickup', money(b.depositHeld > 0 ? b.depositHeld : b.depositDue)] as [string, string]] : []),
  ];
}
