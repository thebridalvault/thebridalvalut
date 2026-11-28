import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BookingDTO, BookingLineDTO, OrderDTO, PaymentDTO } from '@/services/types';
import { rentalInvoice, rentalLineAmounts, saleInvoice, saleLineAmounts, taxIncludedIn } from './invoice';

/* The invoice models read only snapshots, and their totals come from invoiceTotals (D-198, D-199). */

const line = (extra: Partial<BookingLineDTO> = {}): BookingLineDTO => ({
  productId: 'p1', name: 'Ruby Lehenga', qty: 1, unitPrice: 30_000, depositAmount: 20_000, bufferDays: 2,
  startDate: '2026-12-01', endDate: '2026-12-03', blockedFrom: '2026-12-01', blockedUntil: '2026-12-05',
  priceUnit: 'per_rental', rentalDays: 3, lineTotal: 30_000, ...extra,
});
const who = { id: 'u1', name: 'Meera' };
const payment = (kind: PaymentDTO['kind'], amount: number, at: string, extra: Partial<PaymentDTO> = {}): PaymentDTO => ({ id: at, kind, direction: 'in', amount, method: 'Cash', takenBy: who, at, ...extra });

function booking(extra: Partial<BookingDTO> = {}): BookingDTO {
  return {
    id: 'b1', orderId: 'o1', bookingNumber: 'BK-2026-000007', customer: { id: 'c1', name: 'Asha Rao', phone: '+91 90000 00000' }, status: 'reserved',
    lines: [line()], extensions: [], rentalTotal: 30_000, extensionFees: 0, lateFees: 0, damageCharges: 0, paid: 0, depositDue: 20_000, depositHeld: 0,
    depositRefunded: 0, balanceDue: 30_000, createdAt: '2026-11-10T06:00:00.000Z', ...extra,
  };
}

describe('taxIncludedIn reads the snapshot, not today’s settings', () => {
  it('inclusive, exclusive, none', () => {
    assert.equal(taxIncludedIn({ subtotal: 10_000, discount: 1_000, tax: 1_373, total: 9_000 }), true);
    assert.equal(taxIncludedIn({ subtotal: 10_000, discount: 1_000, tax: 1_620, total: 10_620 }), false);
    assert.equal(taxIncludedIn({ subtotal: 10_000, discount: 0, tax: 0, total: 10_000 }), null);
    assert.equal(taxIncludedIn(undefined), null);
  });
});

describe('sale lines', () => {
  it('exclusive tax is added to each line total', () => {
    const lines: OrderDTO['saleLines'] = [{ productId: 'p', name: 'Choker', qty: 2, unitPrice: 5_000, discount: 1_000, tax: 1_620 }];
    const [l] = saleLineAmounts(lines, { subtotal: 10_000, discount: 1_000, tax: 1_620, total: 10_620, depositDue: 0 });
    assert.equal(l!.total, 10_620);
  });
  it('a sale invoice is paid in full', () => {
    const order: OrderDTO = {
      id: 'o2', kind: 'sale', number: 'TBV-2026-000012', status: 'paid', saleLines: [{ productId: 'p', name: 'Choker', qty: 1, unitPrice: 11_800, discount: 0, tax: 1_800 }], bookingIds: [],
      totals: { subtotal: 11_800, discount: 0, tax: 1_800, total: 11_800, depositDue: 0 }, paid: 11_800, balanceDue: 0, depositHeld: 0, createdBy: who, createdAt: '2026-11-10T06:00:00.000Z',
    };
    const inv = saleInvoice(order, [payment('sale', 11_800, '2026-11-10T06:00:00.000Z')]);
    assert.equal(inv.totals.charges, 11_800);
    assert.equal(inv.totals.balanceDue, order.balanceDue);
    assert.equal(inv.taxIncluded, true);
    assert.equal(inv.isSlip, false);
  });
});

describe('rental lines', () => {
  it('spread the order tax exactly and keep gross − discount = total (inclusive)', () => {
    const lines = [line({ lineTotal: 27_000 }), line({ productId: 'p2', unitPrice: 1_000, priceUnit: 'per_day', rentalDays: 3, lineTotal: 2_700 })];
    const amounts = rentalLineAmounts(lines, { subtotal: 33_000, discount: 3_300, tax: 4_530, total: 29_700, depositDue: 40_000 });
    assert.equal(amounts.reduce((n, a) => n + a.tax, 0), 4_530);
    assert.deepEqual(amounts.map((a) => a.gross), [30_000, 3_000]);
    assert.equal(amounts.reduce((n, a) => n + a.discount, 0), 3_300);
    for (const a of amounts) assert.equal(a.gross - a.discount, a.total);
  });
  it('exclusive: the line total holds the tax on top', () => {
    const [a] = rentalLineAmounts([line({ lineTotal: 35_400 })], { subtotal: 30_000, discount: 0, tax: 5_400, total: 35_400, depositDue: 20_000 });
    assert.equal(a!.gross - a!.discount + a!.tax, a!.total);
    assert.equal(a!.discount, 0);
  });
});

describe('rentalInvoice', () => {
  it('nothing received yet is a booking slip (D-192)', () => {
    const inv = rentalInvoice(booking(), [], []);
    assert.equal(inv.isSlip, true);
    assert.equal(inv.totals.balanceDue, 30_000);
  });

  it('matches the booking’s own balance after fees, deposit and an offset', () => {
    const b = booking({
      status: 'returned',
      extensions: [{ fromEnd: '2026-12-03', toEnd: '2026-12-04', at: '2026-12-02T06:00:00.000Z', fee: 10_000, by: who }],
      lines: [line({ endDate: '2026-12-04', returnedAt: '2026-12-06T06:00:00.000Z' })],
      extensionFees: 10_000, lateFees: 2_000, balanceDue: 0, depositHeld: 0,
    });
    const payments = [
      payment('rental', 30_000, '2026-11-10T06:00:00.000Z', { receiptNumber: 'RCP-2026-000001' }),
      payment('deposit', 20_000, '2026-12-01T06:00:00.000Z'),
      payment('extension_fee', 10_000, '2026-12-02T06:00:00.000Z'),
      payment('deposit_refund', 2_000, '2026-12-06T06:00:00.000Z', { direction: 'out', method: 'Deposit offset' }),
      payment('late_fee', 2_000, '2026-12-06T06:00:00.000Z', { method: 'Deposit offset' }),
      payment('deposit_refund', 18_000, '2026-12-06T06:00:01.000Z', { direction: 'out' }),
    ];
    const returns = [{ lineIndex: 0, returnedAt: '2026-12-06T06:00:00.000Z', returnDate: '2026-12-06', condition: 'good' as const, photos: [], lateDays: 2, lateFee: 2_000, damageCharge: 0, depositRefunded: 18_000, processedBy: who }];
    const inv = rentalInvoice(b, [...payments].reverse(), returns);
    assert.equal(inv.isSlip, false);
    assert.deepEqual(inv.fees.map((f) => [f.kind, f.amount]), [['extension_fee', 10_000], ['late_fee', 2_000]]);
    assert.equal(inv.totals.charges, 42_000);
    assert.equal(inv.totals.paid, 42_000);
    assert.equal(inv.totals.balanceDue, b.balanceDue);
    assert.equal(inv.totals.depositHeld, b.depositHeld);
    assert.equal(inv.totals.depositApplied, 2_000);
    assert.equal(inv.totals.depositRefunded, 18_000);
    // Payments print oldest first whatever order they arrive in.
    assert.equal(inv.payments[0]!.receiptNumber, 'RCP-2026-000001');
  });

  it('a cancelled booking prints with no balance', () => {
    const inv = rentalInvoice(booking({ status: 'cancelled', balanceDue: 0 }), [payment('rental', 5_000, '2026-11-10T06:00:00.000Z')], []);
    assert.equal(inv.closed, true);
    assert.equal(inv.totals.balanceDue, 0);
  });
});
