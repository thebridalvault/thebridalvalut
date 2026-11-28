import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { AuditLog } from '@/models/AuditLog';
import { Booking } from '@/models/Booking';
import { Category } from '@/models/Category';
import { Counter } from '@/models/Counter';
import { Customer } from '@/models/Customer';
import { Payment } from '@/models/Payment';
import { Product } from '@/models/Product';
import { User } from '@/models/User';
import { dayToDate } from '@/lib/dates';
import { writeAudit, redact } from './audit';
import { nextSeq, claimOnce } from './counters';
import { blindIndex, decrypt, encrypt, hashSecret, randomDigits, safeEqual, sha256, verifySecret } from './crypto';
import { withTransaction } from './db';
import { resetEnvCache } from './env';
import { startTestDb } from './test/mongo';
import { admin } from './test/requests';

/* B0 data-layer rules: counters, transactions, append-only rows, redaction, indexes, crypto. */

let db: Awaited<ReturnType<typeof startTestDb>>;
before(async () => {
  db = await startTestDb();
});
after(async () => db.stop());
beforeEach(async () => db.reset());

const oid = () => new mongoose.Types.ObjectId();

describe('counters (D-193)', () => {
  test('50 concurrent numbers are unique and gapless', async () => {
    const seqs = await Promise.all(Array.from({ length: 50 }, () => nextSeq('invoice:2026')));
    assert.deepEqual([...seqs].sort((a, b) => a - b), Array.from({ length: 50 }, (_, i) => i + 1));
  });

  test('an aborted transaction does not burn a number', async () => {
    await assert.rejects(
      withTransaction(async (session) => {
        await nextSeq('booking:2026', session);
        throw new Error('conflict');
      })
    );
    assert.equal(await nextSeq('booking:2026'), 1);
  });

  test('claimOnce is true for the first caller only (daily job guard)', async () => {
    const results = await Promise.all([claimOnce('cron:daily:2026-11-17'), claimOnce('cron:daily:2026-11-17'), claimOnce('cron:daily:2026-11-17')]);
    assert.equal(results.filter(Boolean).length, 1);
  });
});

describe('append-only rows (D-19)', () => {
  test('payments cannot be updated or deleted', async () => {
    const p = await Payment.create({ orderId: oid(), kind: 'rental', direction: 'in', amount: 5000, method: 'Cash', takenBy: oid(), at: new Date() });
    await assert.rejects(Payment.updateOne({ _id: p._id }, { $set: { amount: 1 } }), /append-only/);
    await assert.rejects(Payment.deleteOne({ _id: p._id }), /append-only/);
    p.amount = 1;
    await assert.rejects(p.save(), /append-only/);
    assert.equal((await Payment.findById(p._id).lean())!.amount, 5000);
  });

  test('payments reject fractional or zero amounts', async () => {
    await assert.rejects(Payment.create({ orderId: oid(), kind: 'sale', direction: 'in', amount: 10.5, method: 'Cash', takenBy: oid(), at: new Date() }));
    await assert.rejects(Payment.create({ orderId: oid(), kind: 'sale', direction: 'in', amount: 0, method: 'Cash', takenBy: oid(), at: new Date() }));
  });

  test('audit rows cannot be rewritten', async () => {
    await writeAudit(admin, { action: 'settings.update', entity: 'settings', entityId: 'store' });
    await assert.rejects(AuditLog.updateMany({}, { $set: { action: 'x' } }), /append-only/);
  });
});

describe('audit redaction (D-241)', () => {
  test('secrets and personal data never reach the audit log', async () => {
    await writeAudit(admin, {
      action: 'customer.update',
      entity: 'customer',
      entityId: '1',
      before: { name: 'Asha', phone: '+91 98200 00000', email: 'a@x.in', measurements: { bust: 86 } },
      after: { name: 'Asha R', nested: { passwordHash: 'h', token: { hash: 't' } } },
    });
    const row = await AuditLog.findOne().lean();
    // Only the payloads: the row's random _id and timestamp can contain "86" by chance.
    const text = JSON.stringify({ before: row!.before, after: row!.after });
    for (const leaked of ['98200', 'a@x.in', '86', '"h"', '"t"']) assert.ok(!text.includes(leaked), `leaked ${leaked}`);
    assert.equal((row!.before as { name: string }).name, 'Asha');
    assert.equal(row!.actorType, 'user');
  });

  test('redact keeps dates and stringifies ObjectIds', () => {
    const id = oid();
    const at = new Date();
    assert.deepEqual(redact({ id, at, list: [{ pin: '1234' }] }), { id: String(id), at, list: [{ pin: '[redacted]' }] });
  });

  test('an audit row written in an aborted transaction disappears with it', async () => {
    await assert.rejects(
      withTransaction(async (session) => {
        await writeAudit(admin, { action: 'booking.cancel', entity: 'booking', entityId: '1' }, { session });
        throw new Error('abort');
      })
    );
    assert.equal(await AuditLog.countDocuments(), 0);
  });
});

describe('model rules', () => {
  test('unique SKU and barcode', async () => {
    const base = { name: 'Ruby lehenga', category: oid(), tracking: 'unique', stockQty: 1, usableQty: 1, sellable: false, rentable: true, rentalPrice: 1_500_000, rentalPriceUnit: 'per_rental' };
    await Product.create({ ...base, sku: 'leh-ruby', barcode: 'tbv1' });
    await assert.rejects(Product.create({ ...base, sku: 'LEH-RUBY', barcode: 'TBV2' }), { code: 11000 });
    await assert.rejects(Product.create({ ...base, sku: 'LEH-OTHER', barcode: 'TBV1' }), { code: 11000 });
  });

  test('unique email (lowercased); a customer phone index is unique, legacy duplicates aren’t (B4 supersedes D-244)', async () => {
    await User.create({ name: 'A', email: 'Owner@Vault.test', role: 'admin', status: 'active' });
    await assert.rejects(User.create({ name: 'B', email: 'owner@vault.test', role: 'staff' }), { code: 11000 });
    await Customer.create({ name: 'C', phoneIndex: 'idx-1' });
    await assert.rejects(Customer.create({ name: 'D', phoneIndex: 'idx-1' }), { code: 11000 });
    await Customer.create({ name: 'E', legacyPhoneIndex: 'idx-1' });
    await Customer.create({ name: 'F' });
    await Customer.create({ name: 'G' }); // no phone: the partial index ignores both
    assert.equal(await Customer.countDocuments({ $or: [{ phoneIndex: 'idx-1' }, { legacyPhoneIndex: 'idx-1' }] }), 2);
  });

  test('booking lines store whole days and a valid window', async () => {
    const line = {
      productId: oid(),
      nameSnapshot: 'Ruby lehenga',
      qty: 1,
      unitPrice: 1_500_000,
      depositAmount: 500_000,
      bufferDays: 2,
      priceUnit: 'per_rental',
      rentalDays: 5,
      lineTotal: 1_500_000,
      startDate: dayToDate('2026-12-01'),
      endDate: dayToDate('2026-12-05'),
      blockedFrom: dayToDate('2026-12-01'),
      blockedUntil: dayToDate('2026-12-07'),
    };
    const booking = { bookingNumber: 'BK-2026-000001', orderId: oid(), customerId: oid(), status: 'reserved', createdBy: oid() };
    await Booking.create({ ...booking, lines: [line] });
    // A window sent by the caller is ignored: the hook derives it (b0-models.server-test.ts).
    const derived = await Booking.create({ ...booking, bookingNumber: 'BK-2026-000002', lines: [{ ...line, blockedUntil: dayToDate('2026-11-30') }] });
    assert.equal(derived.lines[0]!.blockedUntil.toISOString(), '2026-12-07T00:00:00.000Z');
    await assert.rejects(Booking.create({ ...booking, bookingNumber: 'BK-2026-000003', lines: [{ ...line, startDate: new Date('2026-12-01T05:30:00Z') }] }), /UTC midnight/);
    await assert.rejects(Booking.create({ ...booking, bookingNumber: 'BK-2026-000004', status: 'draft', lines: [line] }), /draft/);
    await assert.rejects(Booking.create({ ...booking, bookingNumber: 'BK-2026-000005', lines: [{ ...line, unitPrice: 99.5 }] }), /whole minor units/);
  });

  test('insertMany keeps a given createdAt (seed relative dates)', async () => {
    const createdAt = new Date('2026-01-02T03:04:05Z');
    await Category.insertMany([{ name: 'Old', createdAt }]);
    assert.equal((await Category.findOne({ name: 'Old' }).lean())!.createdAt.toISOString(), createdAt.toISOString());
  });

  test('TTL indexes exist where data-model.md §3 says', async () => {
    const ttl = async (name: string) => (await mongoose.connection.db!.collection(name).indexes()).find((i) => i.expireAfterSeconds !== undefined)?.expireAfterSeconds;
    assert.equal(await ttl('idempotencyrecords'), 86_400);
    assert.equal(await ttl('uploads'), 3600);
    assert.equal(await ttl('ratelimits'), 0);
    assert.equal(await ttl('authsessions'), 0);
    assert.equal(await ttl('wishlists'), 0);
    assert.equal(await Counter.countDocuments(), 0);
  });

  test('the overlap index covers product, status and the window', async () => {
    const idx = await mongoose.connection.db!.collection('bookings').indexes();
    assert.ok(idx.some((i) => JSON.stringify(i.key) === JSON.stringify({ 'lines.productId': 1, status: 1, 'lines.blockedFrom': 1, 'lines.blockedUntil': 1 })));
  });
});

describe('crypto (D-241)', () => {
  test('AES-GCM round-trips, is versioned, and rejects tampering or another context', () => {
    process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
    resetEnvCache();
    const ctx = 'user:1:mfa';
    const sealed = encrypt('JBSWY3DPEHPK3PXP', ctx);
    assert.match(sealed, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    assert.ok(!sealed.includes('JBSWY3'));
    assert.equal(decrypt(sealed, ctx), 'JBSWY3DPEHPK3PXP');
    // Same key, another record: the AAD doesn't match.
    assert.throws(() => decrypt(sealed, 'user:2:mfa'));
    const [v, iv, tag, body] = sealed.split('.');
    const flipped = Buffer.from(body!, 'base64url');
    flipped.writeUInt8(flipped.readUInt8(flipped.length - 1) ^ 1, flipped.length - 1);
    assert.throws(() => decrypt([v, iv, tag, flipped.toString('base64url')].join('.'), ctx));
    assert.throws(() => decrypt(`v9.${iv}.${tag}.${body}`, ctx), /format/);
    assert.notEqual(encrypt('same', ctx), encrypt('same', ctx));
    // Blind index: stable per context, different across contexts, never the plain value.
    assert.equal(blindIndex('98450 12345', 'customer.phone'), blindIndex('98450 12345', 'customer.phone'));
    assert.notEqual(blindIndex('98450 12345', 'customer.phone'), blindIndex('98450 12345', 'customer.email'));
    delete process.env.DATA_ENCRYPTION_KEY;
    resetEnvCache();
  });

  test('safeEqual compares any lengths', () => {
    assert.equal(safeEqual('a'.repeat(40), 'a'.repeat(40)), true);
    assert.equal(safeEqual('a'.repeat(40), 'a'.repeat(39)), false);
    assert.equal(safeEqual('', ''), true);
    assert.equal(safeEqual('abc', 'abd'), false);
  });

  test('encryption without a key fails loudly, naming the variable only', () => {
    assert.throws(() => encrypt('x', 'test'), /DATA_ENCRYPTION_KEY: not set/);
  });

  test('bcrypt verifies the right secret only, and an unknown account is false', async () => {
    const h = await hashSecret('Ivory-Lace-2026');
    assert.match(h, /^\$2b\$12\$/);
    assert.equal(await verifySecret(h, 'Ivory-Lace-2026'), true);
    assert.equal(await verifySecret(h, 'ivory-lace-2026'), false);
    assert.equal(await verifySecret(null, 'anything'), false);
  });

  test('helpers', () => {
    assert.equal(sha256('a').length, 64);
    assert.match(randomDigits(8), /^\d{8}$/);
  });
});
