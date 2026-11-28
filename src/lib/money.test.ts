import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEPOSIT_OFFSET_METHOD } from './booking-constants';
import { allocate, formatMoney, invoiceTotals, toMajorString, type InvoiceLineAmounts, type LedgerEntry } from './money';
import { priceCart, type PriceableLine, type PricingSettings } from './pricing';

/* Unit tests for the one invoice function (D-198). Run with `npm test`. */

const INR = { currency: 'INR', minorDigits: 2, locale: 'en-IN' };
const sale = (gross: number, extra: Partial<InvoiceLineAmounts> = {}): InvoiceLineAmounts => ({ kind: 'sale', gross, discount: 0, tax: 0, total: gross, deposit: 0, ...extra });
const rental = (gross: number, deposit: number, extra: Partial<InvoiceLineAmounts> = {}): InvoiceLineAmounts => ({ kind: 'rental', gross, discount: 0, tax: 0, total: gross, deposit, ...extra });
const pay = (kind: LedgerEntry['kind'], amount: number, direction: 'in' | 'out' = 'in', method = 'Cash'): LedgerEntry => ({ kind, amount, direction, method });

describe('formatMoney', () => {
  it('formats minor units in the store currency and locale', () => {
    assert.equal(formatMoney(123_456_78, INR), '₹1,23,456.78');
    assert.equal(formatMoney(1050, { currency: 'USD', minorDigits: 2, locale: 'en-US' }), '$10.50');
    assert.equal(formatMoney(1050, { currency: 'JPY', minorDigits: 0, locale: 'ja-JP' }), '￥1,050');
  });
  it('drops a zero minor part only when asked (kiosk, D-178)', () => {
    assert.equal(formatMoney(2_800_000, INR, { wholeWithoutMinor: true }), '₹28,000');
    assert.equal(formatMoney(2_800_050, INR, { wholeWithoutMinor: true }), '₹28,000.50');
  });
  it('refuses fractional minor units', () => {
    assert.throws(() => formatMoney(10.5, INR));
  });
});

describe('toMajorString (CSV)', () => {
  it('writes plain decimals with no symbol or grouping', () => {
    assert.equal(toMajorString(123_456, 2), '1234.56');
    assert.equal(toMajorString(5, 2), '0.05');
    assert.equal(toMajorString(-1999, 2), '-19.99');
    assert.equal(toMajorString(1500, 0), '1500');
    assert.equal(toMajorString(1, 3), '0.001');
  });
});

describe('allocate', () => {
  it('splits exactly, largest remainder first', () => {
    assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
    assert.deepEqual(allocate(10, [3, 0, 7]), [3, 0, 7]);
    assert.equal(allocate(999, [7, 13, 29, 51]).reduce((n, v) => n + v, 0), 999);
  });
  it('gives zeros for nothing to split or no weight', () => {
    assert.deepEqual(allocate(0, [1, 2]), [0, 0]);
    assert.deepEqual(allocate(50, [0, 0]), [0, 0]);
  });
});

describe('invoiceTotals', () => {
  it('a paid sale: totals, nothing due, no deposit', () => {
    const t = invoiceTotals({ lines: [sale(50_000, { discount: 5_000, tax: 6_864, total: 45_000 }), sale(10_000, { tax: 1_525 })], payments: [pay('sale', 55_000, 'in', 'UPI')] });
    assert.equal(t.subtotal, 60_000);
    assert.equal(t.discount, 5_000);
    assert.equal(t.tax, 8_389);
    assert.equal(t.saleTotal, 55_000);
    assert.equal(t.rentalTotal, 0);
    assert.equal(t.charges, 55_000);
    assert.equal(t.paid, 55_000);
    assert.equal(t.balanceDue, 0);
    assert.equal(t.depositDue, 0);
  });

  it('keeps the deposit apart from what is charged and paid', () => {
    const t = invoiceTotals({ lines: [rental(30_000, 20_000)], payments: [pay('rental', 10_000), pay('deposit', 20_000)] });
    assert.equal(t.charges, 30_000);
    assert.equal(t.depositDue, 20_000);
    assert.equal(t.depositTaken, 20_000);
    assert.equal(t.depositHeld, 20_000);
    assert.equal(t.paid, 10_000);
    assert.equal(t.balanceDue, 20_000);
  });

  it('adds extension, late and damage fees to the charges', () => {
    const t = invoiceTotals({
      lines: [rental(30_000, 20_000)],
      fees: [{ kind: 'extension_fee', amount: 6_000 }, { kind: 'late_fee', amount: 2_000 }, { kind: 'late_fee', amount: 1_000 }, { kind: 'damage_charge', amount: 4_500 }],
      payments: [pay('rental', 30_000), pay('extension_fee', 6_000)],
    });
    assert.deepEqual(t.fees, { extension: 6_000, late: 3_000, damage: 4_500 });
    assert.equal(t.feesTotal, 13_500);
    assert.equal(t.charges, 43_500);
    assert.equal(t.balanceDue, 7_500);
  });

  it('fees paid from the deposit (D-151): the deposit drops, the fee counts as paid, no cash refund', () => {
    const t = invoiceTotals({
      lines: [rental(30_000, 20_000)],
      fees: [{ kind: 'late_fee', amount: 3_000 }],
      payments: [
        pay('rental', 30_000),
        pay('deposit', 20_000),
        pay('deposit_refund', 3_000, 'out', DEPOSIT_OFFSET_METHOD),
        pay('late_fee', 3_000, 'in', DEPOSIT_OFFSET_METHOD),
        pay('deposit_refund', 17_000, 'out', 'Cash'),
      ],
    });
    assert.equal(t.depositApplied, 3_000);
    assert.equal(t.depositRefunded, 17_000);
    assert.equal(t.depositHeld, 0);
    assert.equal(t.paid, 33_000);
    assert.equal(t.balanceDue, 0);
  });

  it('refunds reduce what was paid; an overpayment shows as credit', () => {
    const refunded = invoiceTotals({ lines: [sale(10_000)], payments: [pay('sale', 10_000), pay('refund', 4_000, 'out')] });
    assert.equal(refunded.refunded, 4_000);
    assert.equal(refunded.paid, 6_000);
    assert.equal(refunded.balanceDue, 4_000);
    const over = invoiceTotals({ lines: [rental(10_000, 0)], payments: [pay('rental', 12_000)] });
    assert.equal(over.balanceDue, 0);
    assert.equal(over.credit, 2_000);
  });

  it('a cancelled booking or void order owes nothing, but keeps its figures', () => {
    const t = invoiceTotals({ lines: [rental(30_000, 20_000)], payments: [pay('rental', 5_000)], closed: true });
    assert.equal(t.charges, 30_000);
    assert.equal(t.paid, 5_000);
    assert.equal(t.balanceDue, 0);
  });

  it('an empty invoice is all zeros', () => {
    const t = invoiceTotals({ lines: [] });
    assert.equal(t.charges + t.paid + t.balanceDue + t.depositDue + t.subtotal, 0);
  });
});

describe('the POS cart uses the same totals (priceCart → invoiceTotals)', () => {
  const settings = (mode: 'inclusive' | 'exclusive' | 'none'): PricingSettings => ({
    tax: { mode, rates: [{ id: 'g', label: 'GST 18%', percentBp: 1800 }], defaultRateId: 'g' },
    rental: { defaultBufferDays: 2, depositRule: { type: 'percent', value: 5000 } },
  });
  const lines: PriceableLine[] = [
    { type: 'sale', qty: 2, product: { salePrice: 12_345, rentalPriceUnit: 'per_rental' } },
    { type: 'rental', qty: 1, startDate: '2026-12-01', endDate: '2026-12-05', product: { rentalPrice: 2_999, rentalPriceUnit: 'per_day' } },
    { type: 'rental', qty: 1, startDate: '2026-12-01', endDate: '2026-12-02', product: { rentalPrice: 45_000, rentalPriceUnit: 'per_rental', depositAmount: 30_000 } },
  ];
  for (const mode of ['inclusive', 'exclusive', 'none'] as const) {
    it(`${mode} tax: cart totals equal invoiceTotals over the priced lines`, () => {
      const cart = priceCart(lines, settings(mode), { type: 'percent', value: 1_000 });
      const t = invoiceTotals({ lines: cart.lines.map((l, i) => ({ kind: lines[i]!.type, gross: l.gross ?? 0, discount: l.discount, tax: l.tax, total: l.total, deposit: l.deposit })) });
      assert.equal(cart.total, t.goodsTotal);
      assert.equal(cart.subtotal, t.subtotal);
      assert.equal(cart.discount, t.discount);
      assert.equal(cart.tax, t.tax);
      assert.equal(cart.depositDue, t.depositDue);
      assert.equal(cart.saleTotal + cart.rentalTotal, cart.total);
      // Every line obeys gross − discount (+ tax added) = total.
      for (const l of cart.lines) assert.equal((l.gross ?? 0) - l.discount + (mode === 'exclusive' ? l.tax : 0), l.total);
    });
  }
});
