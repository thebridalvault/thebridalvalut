import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BookingDTO, BookingLineDTO, PaymentDTO, ReturnRecordDTO } from '@/services/types';
import { computeBookingTotals, computeLateFee, formatDate, formatMoney, quotedLateFeePerDay } from './billing';
import { rentalInvoice } from './invoice';

/* WhatsApp plan §2: one module for every amount a customer is told. */

const IST = 'Asia/Kolkata';
const settings = { currency: 'INR', currencyMinorDigits: 2, locale: 'en-IN', timezone: IST, rental: { lateFee: { type: 'per_day_flat' as const, value: 50_000, graceDays: 0 } } };

const line = (extra: Partial<BookingLineDTO> = {}): BookingLineDTO => ({
  productId: 'p1', name: 'Ivory lace gown', qty: 1, unitPrice: 300_000, depositAmount: 200_000, bufferDays: 2,
  startDate: '2026-12-01', endDate: '2026-12-03', blockedFrom: '2026-12-01', blockedUntil: '2026-12-05',
  priceUnit: 'per_rental', rentalDays: 3, lineTotal: 300_000, ...extra,
});
const who = { id: 'u1', name: 'Meera' };
const pay = (kind: PaymentDTO['kind'], amount: number, extra: Partial<PaymentDTO> = {}): PaymentDTO => ({ id: `${kind}${amount}`, kind, direction: 'in', amount, method: 'Cash', takenBy: who, at: '2026-11-20T06:00:00.000Z', ...extra });
const booking = (extra: Partial<BookingDTO> = {}): BookingDTO => ({
  id: 'b1', orderId: 'o1', bookingNumber: 'BK-2026-000007', customer: { id: 'c1', name: 'Asha Rao' }, status: 'picked_up',
  lines: [line()], extensions: [], rentalTotal: 300_000, extensionFees: 0, lateFees: 0, damageCharges: 0, paid: 0, depositDue: 200_000, depositHeld: 0,
  depositRefunded: 0, balanceDue: 300_000, createdAt: '2026-11-10T06:00:00.000Z', ...extra,
});
/** An instant on a store-local day and hour (IST is UTC+05:30). */
const istAt = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`);

describe('computeLateFee', () => {
  const base = { dueDate: '2026-12-03', lateFeePerDay: 50_000, graceDays: 0, timezone: IST };
  it('on time: returned on the due day', () => {
    assert.deepEqual(computeLateFee({ ...base, returnedAt: '2026-12-03' }), { daysLate: 0, billableDays: 0, perDay: 50_000, fee: 0 });
  });
  it('one day late', () => {
    assert.equal(computeLateFee({ ...base, returnedAt: '2026-12-04' }).fee, 50_000);
  });
  it('many days late, counted as of now for items still out', () => {
    const f = computeLateFee({ ...base, asOf: istAt('2026-12-13', '10:00') });
    assert.equal(f.daysLate, 10);
    assert.equal(f.fee, 500_000);
  });
  it('grace days are not charged', () => {
    const f = computeLateFee({ ...base, graceDays: 2, returnedAt: '2026-12-06' });
    assert.equal(f.daysLate, 3);
    assert.equal(f.billableDays, 1);
    assert.equal(f.fee, 50_000);
    assert.equal(computeLateFee({ ...base, graceDays: 2, returnedAt: '2026-12-05' }).fee, 0);
  });
  it('days are store-local: 23:30 and 00:30 IST fall on different days', () => {
    // 2026-12-03 23:30 IST is 18:00 UTC the same day; 00:30 IST on the 4th is 19:00 UTC on the 3rd.
    assert.equal(computeLateFee({ ...base, returnedAt: istAt('2026-12-03', '23:30') }).daysLate, 0);
    assert.equal(computeLateFee({ ...base, returnedAt: istAt('2026-12-04', '00:30') }).daysLate, 1);
    assert.equal(computeLateFee({ ...base, returnedAt: new Date('2026-12-03T19:00:00Z') }).daysLate, 1);
  });
});

describe('computeBookingTotals', () => {
  it('partial payment: balance from the ledger, deposit apart', () => {
    const t = computeBookingTotals({ booking: booking({ status: 'reserved' }), payments: [pay('rental', 100_000), pay('deposit', 200_000)], returns: [], settings, asOf: istAt('2026-11-25', '10:00') });
    assert.equal(t.total, 300_000);
    assert.equal(t.paid, 100_000);
    assert.equal(t.balanceDue, 200_000);
    assert.equal(t.depositHeld, 200_000);
    assert.equal(t.lateFeesAccrued, 0);
    assert.equal(t.totalDueNow, 200_000);
  });

  it('a refund lowers what was paid', () => {
    const t = computeBookingTotals({ booking: booking(), payments: [pay('rental', 300_000), pay('refund', 50_000, { direction: 'out' })], returns: [], settings, asOf: istAt('2026-12-02', '10:00') });
    assert.equal(t.paid, 250_000);
    assert.equal(t.balanceDue, 50_000);
  });

  it('items still out accrue late fees day by day in the store timezone', () => {
    const b = booking();
    const payments = [pay('rental', 300_000), pay('deposit', 200_000)];
    const late = (at: Date) => computeBookingTotals({ booking: b, payments, returns: [], settings, asOf: at });
    assert.equal(late(istAt('2026-12-03', '23:59')).lateDays, 0);
    const one = late(istAt('2026-12-04', '00:01'));
    assert.equal(one.lateDays, 1);
    assert.equal(one.lateFeePerDay, 50_000);
    assert.equal(one.lateFeesAccrued, 50_000);
    assert.equal(one.totalDueNow, 50_000);
    const many = late(istAt('2026-12-10', '10:00'));
    assert.equal(many.lateDays, 7);
    assert.equal(many.lateFeesAccrued, 350_000);
    assert.equal(many.depositToRefund, 0);
    assert.equal(many.dueDate, '2026-12-03');
  });

  it('a percent rule charges each late item its own share', () => {
    const s = { ...settings, rental: { lateFee: { type: 'per_day_percent' as const, value: 1_000, graceDays: 0 } } };
    const b = booking({ lines: [line(), line({ productId: 'p2', unitPrice: 100_000, lineTotal: 100_000 })] });
    const t = computeBookingTotals({ booking: b, payments: [], returns: [], settings: s, asOf: istAt('2026-12-05', '10:00') });
    assert.equal(t.lateFeePerDay, 30_000 + 10_000);
    assert.equal(t.lateFeesAccrued, 2 * 40_000);
    assert.equal(quotedLateFeePerDay(b.lines, s.rental.lateFee), 40_000);
  });

  it('a returned booking: charged fees and the deposit refund come from the ledger', () => {
    const returns: ReturnRecordDTO[] = [{ lineIndex: 0, returnedAt: '2026-12-05T06:00:00.000Z', returnDate: '2026-12-05', condition: 'damaged', photos: [], lateDays: 2, lateFee: 100_000, damageCharge: 50_000, depositRefunded: 50_000, processedBy: who }];
    const b = booking({ status: 'returned', lines: [line({ returnedAt: '2026-12-05T06:00:00.000Z' })] });
    const payments = [
      pay('rental', 300_000),
      pay('deposit', 200_000),
      pay('late_fee', 100_000, { method: 'Deposit offset' }),
      pay('damage_charge', 50_000, { method: 'Deposit offset' }),
      pay('deposit_refund', 150_000, { direction: 'out', method: 'Deposit offset' }),
      pay('deposit_refund', 50_000, { direction: 'out' }),
    ];
    const t = computeBookingTotals({ booking: b, payments, returns, settings, asOf: istAt('2026-12-05', '12:00') });
    assert.equal(t.lateFeesCharged, 100_000);
    assert.equal(t.damageCharges, 50_000);
    assert.equal(t.depositRefunded, 50_000);
    assert.equal(t.balanceDue, 0);
    assert.equal(t.lateFeesAccrued, 0);
  });

  it('agrees with the printed invoice for the same booking', () => {
    const b = booking({ status: 'reserved' });
    const payments = [pay('rental', 120_000), pay('deposit', 200_000)];
    const inv = rentalInvoice(b, payments, []).totals;
    const t = computeBookingTotals({ booking: b, payments, returns: [], settings });
    assert.deepEqual([t.total, t.paid, t.balanceDue, t.depositHeld], [inv.charges, inv.paid, inv.balanceDue, inv.depositHeld]);
  });
});

describe('formatting', () => {
  it('money in the store currency and locale', () => {
    assert.equal(formatMoney(250_000, settings), '₹2,500.00');
  });
  it('days in the store timezone', () => {
    assert.equal(formatDate('2026-12-12', settings), '12 Dec 2026');
    assert.equal(formatDate(new Date('2026-12-11T19:00:00Z'), settings), '12 Dec 2026');
  });
});
