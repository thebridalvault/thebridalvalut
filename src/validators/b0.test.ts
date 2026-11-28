import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { availabilityCheckSchema, bookingCreateSchema } from './booking';
import { customerCreateSchema, customerUpdateSchema } from './customer';
import { productCreateSchema } from './product';

/* B0 validator rules: prices never come from the client, dates are real days, phones normalised. */

const P = '66030000000000000000000a';
const C = '66040000000000000000000a';
const rental = { type: 'rental', productId: P, qty: 1, startDate: '2026-01-01', endDate: '2026-01-05' };
const sale = { type: 'sale', productId: P, qty: 1 };
const checkout = (lines: unknown[], extra: Record<string, unknown> = {}) => bookingCreateSchema.safeParse({ customerId: C, lines, termsAccepted: true, ...extra });

describe('booking create input', () => {
  test('accepts productId, type, qty, dates and the discount share', () => {
    const r = checkout([rental, { ...sale, discount: 500 }]);
    assert.ok(r.success, JSON.stringify(r.error?.issues));
  });

  test('rejects any price or total sent by the client', () => {
    for (const field of ['unitPrice', 'price', 'lineTotal', 'depositAmount', 'rentalPrice']) {
      assert.equal(checkout([{ ...rental, [field]: 1 }]).success, false, `rental ${field}`);
      assert.equal(checkout([{ ...sale, [field]: 1 }]).success, false, `sale ${field}`);
    }
  });

  test('top-level totals are never part of the input', () => {
    const r = checkout([rental], { subtotal: 1, totalAmount: 1, total: 1 });
    assert.ok(r.success);
    assert.ok(!('subtotal' in r.data) && !('totalAmount' in r.data) && !('total' in r.data));
  });

  test('sale lines reject dates', () => {
    assert.equal(checkout([{ ...sale, startDate: '2026-01-01', endDate: '2026-01-02' }]).success, false);
  });

  test('rental lines need both dates, end on or after start, as real YYYY-MM-DD days', () => {
    assert.equal(checkout([{ ...rental, endDate: undefined }]).success, false);
    assert.equal(checkout([{ ...rental, endDate: '2025-12-31' }]).success, false);
    assert.equal(checkout([{ ...rental, startDate: '01/01/2026' }]).success, false);
    assert.equal(checkout([{ ...rental, startDate: '2026-02-30', endDate: '2026-03-02' }]).success, false);
    assert.ok(checkout([{ ...rental, endDate: '2026-01-01' }]).success, 'a 1-day rental is fine');
  });

  test('a rental needs a customer', () => {
    assert.equal(bookingCreateSchema.safeParse({ lines: [rental], termsAccepted: true }).success, false);
  });

  test('the availability check uses the same strict lines', () => {
    assert.equal(availabilityCheckSchema.safeParse({ lines: [{ ...sale, startDate: '2026-01-01' }] }).success, false);
    assert.ok(availabilityCheckSchema.safeParse({ lines: [rental, sale] }).success);
  });
});

describe('product create', () => {
  const base = { name: 'Ruby lehenga', sku: 'leh-ruby', category: P, barcode: 'tbv1', tracking: 'unique', stockQty: 1, rentalPriceUnit: 'per_rental', images: [], showOnKiosk: true };

  test('must be for rent, for sale or both, with a price above zero for each mode', () => {
    assert.equal(productCreateSchema.safeParse({ ...base, sellable: false, rentable: false }).success, false);
    assert.equal(productCreateSchema.safeParse({ ...base, sellable: false, rentable: true }).success, false);
    assert.equal(productCreateSchema.safeParse({ ...base, sellable: false, rentable: true, rentalPrice: 0 }).success, false);
    assert.equal(productCreateSchema.safeParse({ ...base, sellable: true, rentable: false, salePrice: 0 }).success, false);
    const ok = productCreateSchema.safeParse({ ...base, sellable: true, rentable: true, salePrice: 9_900_000, rentalPrice: 1_500_000 });
    assert.ok(ok.success);
    assert.equal(ok.data.sku, 'LEH-RUBY');
  });

  test('prices are whole minor units', () => {
    assert.equal(productCreateSchema.safeParse({ ...base, sellable: false, rentable: true, rentalPrice: 15.5 }).success, false);
  });
});

describe('customer input', () => {
  test('phone is normalised and an empty email counts as missing', () => {
    const r = customerCreateSchema.safeParse({ name: 'Asha', phone: '  +91  98200   11111 ', email: '' });
    assert.ok(r.success);
    assert.equal(r.data.phone, '+91 98200 11111');
    assert.equal(r.data.email, undefined);
  });

  test('invalid phone and email are refused', () => {
    assert.equal(customerCreateSchema.safeParse({ name: 'A', phone: '12' }).success, false);
    assert.equal(customerCreateSchema.safeParse({ name: 'A', phone: '9820011111', email: 'nope' }).success, false);
  });

  test('update accepts a subset; an empty email clears it', () => {
    const r = customerUpdateSchema.safeParse({ email: '' });
    assert.ok(r.success);
    assert.equal(r.data.email, '');
  });
});
