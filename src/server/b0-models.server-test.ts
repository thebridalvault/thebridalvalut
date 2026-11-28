import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { toUTCDay } from '@/lib/dates';
import { Booking } from '@/models/Booking';
import { Customer } from '@/models/Customer';
import { Product } from '@/models/Product';
import { StoreSettingsModel } from '@/models/StoreSettings';
import { getAvailability } from './availability';
import { startTestDb } from './test/mongo';

/*
 * B0 definition of done: the booking pre-validate hook, the product and customer hooks, and
 * getAvailability() against an in-memory MongoDB, including the buffer edge (a booking ending
 * Jan 5 with 2 buffer days blocks a request starting Jan 7 but not one starting Jan 8).
 */

let db: Awaited<ReturnType<typeof startTestDb>>;
before(async () => {
  db = await startTestDb();
});
after(async () => db.stop());
beforeEach(async () => db.reset());

const oid = () => new mongoose.Types.ObjectId();
const d = (day: string) => toUTCDay(day);
const TODAY = '2026-01-01';

async function product(over: Record<string, unknown> = {}) {
  return Product.create({
    name: 'Ruby lehenga',
    sku: `SKU-${new mongoose.Types.ObjectId().toString().slice(-6)}`,
    category: oid(),
    tracking: 'unique',
    stockQty: 1,
    usableQty: 1,
    sellable: false,
    rentable: true,
    rentalPrice: 1_500_000,
    rentalPriceUnit: 'per_rental',
    bufferDays: 2,
    ...over,
  });
}

let seq = 0;
function line(productId: unknown, start: string, end: string, over: Record<string, unknown> = {}) {
  return { productId, nameSnapshot: 'Ruby lehenga', qty: 1, unitPrice: 1_500_000, depositAmount: 500_000, bufferDays: 2, priceUnit: 'per_rental', startDate: d(start), endDate: d(end), ...over };
}
async function booking(status: string, lines: Record<string, unknown>[], over: Record<string, unknown> = {}) {
  seq += 1;
  return Booking.create({ bookingNumber: `BK-2026-${String(seq).padStart(6, '0')}`, orderId: oid(), customerId: oid(), createdBy: oid(), status, lines, ...over });
}

describe('booking pre-validate hook', () => {
  test('derives the window from start, end and buffer, ignoring what the caller sent', async () => {
    const p = await product();
    const b = await booking('reserved', [line(p._id, '2026-01-01', '2026-01-05', { blockedFrom: d('2025-06-01'), blockedUntil: d('2025-06-02') })]);
    assert.equal(b.lines[0]!.blockedFrom.toISOString(), '2026-01-01T00:00:00.000Z');
    assert.equal(b.lines[0]!.blockedUntil.toISOString(), '2026-01-07T00:00:00.000Z');
  });

  test('snapshots rental days and the line total on create, and sums the booking totals', async () => {
    const p = await product();
    const b = await booking('reserved', [
      line(p._id, '2026-01-01', '2026-01-05'),
      line(p._id, '2026-02-01', '2026-02-03', { priceUnit: 'per_day', unitPrice: 200_000, qty: 2, depositAmount: 100_000 }),
    ]);
    assert.equal(b.lines[0]!.rentalDays, 5);
    assert.equal(b.lines[0]!.lineTotal, 1_500_000);
    assert.equal(b.lines[1]!.lineTotal, 200_000 * 2 * 3);
    assert.equal(b.rentalTotal, 1_500_000 + 1_200_000);
    assert.equal(b.depositTotal, 600_000);
  });

  test('keeps a priced line total from checkout (discounts) instead of recomputing it', async () => {
    const p = await product();
    const b = await booking('reserved', [line(p._id, '2026-01-01', '2026-01-05', { lineTotal: 1_200_000 })]);
    assert.equal(b.lines[0]!.lineTotal, 1_200_000);
    assert.equal(b.rentalTotal, 1_200_000);
  });

  test('extending moves the window with the end date; the snapshots stay', async () => {
    const p = await product();
    const b = await booking('reserved', [line(p._id, '2026-01-01', '2026-01-05')]);
    b.lines[0]!.endDate = d('2026-01-09');
    await b.save();
    assert.equal(b.lines[0]!.blockedUntil.toISOString(), '2026-01-11T00:00:00.000Z');
    assert.equal(b.lines[0]!.rentalDays, 5);
    assert.equal(b.lines[0]!.lineTotal, 1_500_000);
  });

  test('a return re-bases the window on the return day: early shrinks, late grows, lost has no cleaning', async () => {
    const p = await product({ tracking: 'quantity', stockQty: 3, usableQty: 3 });
    const b = await booking('picked_up', [line(p._id, '2026-01-01', '2026-01-05'), line(p._id, '2026-01-01', '2026-01-05'), line(p._id, '2026-01-01', '2026-01-05')]);
    b.lines[0]!.returnedOn = d('2026-01-03');
    b.lines[1]!.returnedOn = d('2026-01-08');
    b.lines[2]!.returnedOn = d('2026-01-04');
    b.lines[2]!.condition = 'lost';
    await b.save();
    assert.equal(b.lines[0]!.blockedUntil.toISOString(), '2026-01-05T00:00:00.000Z');
    assert.equal(b.lines[1]!.blockedUntil.toISOString(), '2026-01-10T00:00:00.000Z');
    assert.equal(b.lines[2]!.blockedUntil.toISOString(), '2026-01-04T00:00:00.000Z');
  });

  test('cleaning marked done early caps the window, never before the start', async () => {
    const p = await product();
    const b = await booking('returned', [line(p._id, '2026-01-01', '2026-01-05', { returnedOn: d('2026-01-05') })], { completedOn: d('2026-01-06') });
    assert.equal(b.lines[0]!.blockedUntil.toISOString(), '2026-01-06T00:00:00.000Z');
    const early = await booking('returned', [line(p._id, '2026-03-10', '2026-03-12', { returnedOn: d('2026-03-10') })], { completedOn: d('2026-03-01') });
    assert.equal(early.lines[0]!.blockedUntil.toISOString(), '2026-03-10T00:00:00.000Z');
  });

  test('refuses an end before the start, and the never-stored draft status', async () => {
    const p = await product();
    await assert.rejects(booking('reserved', [line(p._id, '2026-01-05', '2026-01-01')]), /end day must be on or after/);
    await assert.rejects(booking('draft', [line(p._id, '2026-01-01', '2026-01-05')]), /draft/);
  });
});

describe('product and customer hooks', () => {
  test('barcode defaults to the SKU; the first image becomes primary', async () => {
    const p = await product({ sku: 'leh-ruby-m', images: [{ url: 'https://cdn/a.webp', alt: 'Front' }, { url: 'https://cdn/b.webp', alt: 'Back' }] });
    assert.equal(p.barcode, 'LEH-RUBY-M');
    assert.deepEqual(p.images.map((i: { isPrimary?: boolean | null }) => i.isPrimary), [true, false]);
    const q = await product({ images: [{ url: 'https://cdn/a.webp', alt: 'Front' }, { url: 'https://cdn/b.webp', alt: 'Back', isPrimary: true }] });
    assert.deepEqual(q.images.map((i: { isPrimary?: boolean | null }) => i.isPrimary), [false, true]);
  });

  test('a product must be rentable, for sale or both, with a price above zero for each', async () => {
    await assert.rejects(product({ rentable: false, sellable: false }), /for rent, for sale, or both/);
    await assert.rejects(product({ rentalPrice: 0 }), /rental price above zero/);
    await assert.rejects(product({ sellable: true }), /sale price above zero/);
    await assert.rejects(product({ usableQty: 2 }), /exceed stock/);
  });

  test('customers hold no plaintext contact fields (B4: sealed by src/server/customers.ts, not the model)', async () => {
    const c = await Customer.create({ name: 'Asha', phone: '+91 98200 11111', email: 'asha@example.com', phoneKey: '9820011111' } as Record<string, unknown>);
    const raw = (await Customer.collection.findOne({ _id: c._id }))!;
    for (const k of ['phone', 'email', 'phoneKey', 'address']) assert.equal(raw[k], undefined, k);
  });
});

describe('getAvailability', () => {
  test('the buffer edge: a booking ending Jan 5 (+2) blocks a request from Jan 7, not from Jan 8', async () => {
    const p = await product();
    await booking('reserved', [line(p._id, '2026-01-01', '2026-01-05')]);
    assert.deepEqual(await getAvailability(String(p._id), '2026-01-07', '2026-01-09', { today: TODAY }), { total: 1, reserved: 1, available: 0 });
    assert.deepEqual(await getAvailability(String(p._id), '2026-01-08', '2026-01-09', { today: TODAY }), { total: 1, reserved: 0, available: 1 });
  });

  test('the product’s buffer applies to the requested range too', async () => {
    const p = await product();
    await booking('reserved', [line(p._id, '2026-01-10', '2026-01-12')]);
    // Request Jan 6–8 + 2 cleaning days reaches Jan 10.
    assert.equal((await getAvailability(String(p._id), '2026-01-06', '2026-01-08', { today: TODAY })).available, 0);
    assert.equal((await getAvailability(String(p._id), '2026-01-05', '2026-01-07', { today: TODAY })).available, 1);
  });

  test('only reserved, picked_up and returned block', async () => {
    const p = await product();
    for (const status of ['cancelled', 'completed']) await booking(status, [line(p._id, '2026-01-01', '2026-01-05')]);
    assert.equal((await getAvailability(String(p._id), '2026-01-02', '2026-01-03', { today: TODAY })).reserved, 0);
    for (const status of ['reserved', 'picked_up', 'returned']) {
      await Booking.deleteMany({});
      await booking(status, [line(p._id, '2026-01-01', '2026-01-05')]);
      assert.equal((await getAvailability(String(p._id), '2026-01-02', '2026-01-03', { today: TODAY })).reserved, 1, status);
    }
  });

  test('$elemMatch: conditions must hold on the same line, not across lines', async () => {
    const p = await product();
    const other = await product();
    // Line 1: this product, but in March. Line 2: another product on the requested days.
    await booking('reserved', [line(p._id, '2026-03-01', '2026-03-03'), line(other._id, '2026-01-01', '2026-01-05')]);
    assert.equal((await getAvailability(String(p._id), '2026-01-02', '2026-01-03', { today: TODAY })).reserved, 0);
  });

  test('sums overlapping quantities for multi-unit products', async () => {
    const p = await product({ tracking: 'quantity', stockQty: 5, usableQty: 4 });
    await booking('reserved', [line(p._id, '2026-01-01', '2026-01-05', { qty: 2 })]);
    await booking('picked_up', [line(p._id, '2026-01-04', '2026-01-06', { qty: 1 })]);
    assert.deepEqual(await getAvailability(String(p._id), '2026-01-03', '2026-01-04', { today: TODAY }), { total: 4, reserved: 3, available: 1 });
  });

  test('summing is conservative above quantity 1 (two bookings that don’t overlap each other)', async () => {
    const p = await product({ tracking: 'quantity', stockQty: 2, usableQty: 2 });
    await booking('reserved', [line(p._id, '2026-01-01', '2026-01-02', { bufferDays: 0 })]);
    await booking('reserved', [line(p._id, '2026-01-10', '2026-01-11', { bufferDays: 0 })]);
    // A long request touches both; on no single day are both units out, but the sum counts 2.
    assert.equal((await getAvailability(String(p._id), '2026-01-01', '2026-01-11', { today: TODAY })).available, 0);
  });

  test('excludeBookingId leaves that booking out (extend, date edit)', async () => {
    const p = await product();
    const b = await booking('reserved', [line(p._id, '2026-01-01', '2026-01-05')]);
    assert.equal((await getAvailability(String(p._id), '2026-01-04', '2026-01-08', { today: TODAY, excludeBookingId: String(b._id) })).available, 1);
  });

  test('an overdue item still out keeps blocking until today + its buffer (D-89)', async () => {
    const p = await product();
    await booking('picked_up', [line(p._id, '2026-01-01', '2026-01-05')]); // stored window ends Jan 7
    // Today is Jan 20 and it isn't back: blocked until Jan 22.
    assert.equal((await getAvailability(String(p._id), '2026-01-21', '2026-01-21', { today: '2026-01-20' })).available, 0);
    assert.equal((await getAvailability(String(p._id), '2026-01-23', '2026-01-24', { today: '2026-01-20' })).available, 1);
  });

  test('uses the store default buffer when the product has none', async () => {
    await StoreSettingsModel.create({
      storeName: 'Vault', timezone: 'Asia/Kolkata', locale: 'en-IN', currency: 'INR', currencyMinorDigits: 2,
      tax: { mode: 'none', rates: [], defaultRateId: '' }, paymentMethods: ['Cash'],
      rental: { defaultBufferDays: 4, depositRule: { type: 'flat', value: 0 }, lateFee: { type: 'per_day_flat', value: 0 } },
      invoice: { prefix: 'TBV', nextNumber: 1, bookingPrefix: 'BK', receiptPrefix: 'RCP' },
    });
    const p = await product({ bufferDays: undefined });
    await booking('reserved', [line(p._id, '2026-01-10', '2026-01-12')]);
    // Request Jan 5–6 + 4 store buffer days = until Jan 10.
    assert.equal((await getAvailability(String(p._id), '2026-01-05', '2026-01-06', { today: TODAY })).available, 0);
  });

  test('an unknown or malformed product id is a 404', async () => {
    await assert.rejects(getAvailability(String(oid()), '2026-01-01', '2026-01-02'), { code: 'NOT_FOUND' });
    await assert.rejects(getAvailability('not-an-id', '2026-01-01', '2026-01-02'), { code: 'NOT_FOUND' });
  });
});
