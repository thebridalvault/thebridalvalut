/*
 * npm run db:seed [-- --reset] [-- --staging] [-- --allow-db=<name>]
 *
 * Development and staging only. Loads the seed fixtures (buildSeed() in scripts/seed/fixtures.ts)
 * into MongoDB: realistic products, customers, bookings, orders and payments with fixed ids,
 * numbers and barcodes, and dates relative to today (the Playwright suite relies on them).
 * Refuses production (scripts/seed/guard.ts: NODE_ENV/VERCEL_ENV, the production database name or
 * users, any name that doesn't look like dev/staging/test unless confirmed with --allow-db=<name>,
 * D-370); refuses a database that already has users unless --reset (which empties every collection).
 *
 * Passwords: every active or deactivated seed user gets SEED_PASSWORD (default bridalvault@123 in
 * development; --staging requires a SEED_PASSWORD of 12+ characters that isn't the default). Their
 * first sign-in must change it (D-343). Not seeded: kiosk devices and wishlists (pair a tablet in
 * Admin › Kiosk devices, B6), booking and return photos (keys with no object behind them).
 * Customers are encrypted by the B4 migration (needs DATA_ENCRYPTION_KEY).
 */
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import sharp from 'sharp';
import '@/models';
import { AuditLog } from '@/models/AuditLog';
import { Booking } from '@/models/Booking';
import { Category } from '@/models/Category';
import { Counter } from '@/models/Counter';
import { Customer } from '@/models/Customer';
import { Order } from '@/models/Order';
import { Payment } from '@/models/Payment';
import { Product } from '@/models/Product';
import { Receipt } from '@/models/Receipt';
import { ReturnRecord } from '@/models/ReturnRecord';
import { StoreSettingsModel } from '@/models/StoreSettings';
import { User } from '@/models/User';
import { phoneKey } from '@/lib/customer-constants';
import { dateToDay, dayToDate, toStoreDay } from '@/lib/dates';
import { rentalLineAmounts, saleLineAmounts } from '@/lib/invoice';
import { invoiceTotals } from '@/lib/money';
import { buildSeed } from './seed/fixtures';
import { redact } from '@/server/audit';
import { encryptLegacyCustomers, plaintextCustomerCount } from '@/server/customer-migration';
import { hashSecret, sha256 } from '@/server/crypto';
import { hashPassword } from '@/server/password';
import { connectDb, disconnectDb } from '@/server/db';
import { applyCollectionValidators } from '@/server/db-validators';
import { env } from '@/server/env';
import { objectStore } from '@/server/storage';
import { assertSeedAllowed } from './seed/guard';

const SYSTEM_ACTOR = 'system';

const DEFAULT_PASSWORD = 'bridalvault@123';

function seedPassword(staging: boolean): string {
  const password = process.env.SEED_PASSWORD;
  if (!staging) return password ?? DEFAULT_PASSWORD;
  if (!password || password.length < 12 || password === DEFAULT_PASSWORD) throw new Error('--staging needs SEED_PASSWORD: 12+ characters, not the development default.');
  return password;
}

async function main() {
  const reset = process.argv.includes('--reset');
  const staging = process.argv.includes('--staging');
  const allowDb = process.argv.find((a) => a.startsWith('--allow-db='))?.slice('--allow-db='.length);
  // First, from the raw environment: a production target is refused before anything else is read.
  const target = { nodeEnv: process.env.NODE_ENV, vercelEnv: process.env.VERCEL_ENV, uri: process.env.MONGODB_URI ?? '', dbName: process.env.MONGODB_DB, allowDb };
  assertSeedAllowed(target);
  env();
  const password = seedPassword(staging);

  await connectDb();
  // Again with the name the server reports, in case the URI and MONGODB_DB were read differently.
  assertSeedAllowed({ ...target, dbName: mongoose.connection.name });
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  // The seed goes through the same database-side rules as the app (B5).
  await applyCollectionValidators();

  if ((await User.estimatedDocumentCount()) > 0) {
    if (!reset) throw new Error('The database already has users. Run `npm run db:seed -- --reset` to wipe it and seed again.');
    for (const c of await mongoose.connection.db!.collections()) await c.deleteMany({});
  }

  const seed = buildSeed(new Date());
  const passwordHash = await hashPassword(password);
  const at = (iso: string | undefined) => (iso ? new Date(iso) : undefined);
  const year = seed.today.slice(0, 4);

  /* settings */
  const { exitPinSet: _pinSet, currencyLocked: _locked, invoiceMinNextNumber: _min, ...settings } = seed.settings as typeof seed.settings & Record<string, unknown>;
  await StoreSettingsModel.create({ ...settings, _id: 'store', kiosk: { ...seed.settings.kiosk, exitPinHash: await hashSecret(seed.kioskExitPin) } });

  /* people */
  await User.insertMany(
    seed.users.map((u) => ({
      _id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone,
      role: u.role,
      status: u.status,
      passwordHash: u.status === 'invited' ? null : passwordHash,
      token: u.invite ? { hash: sha256(u.invite.token), purpose: u.invite.purpose, expiresAt: new Date(u.invite.expiresAt) } : undefined,
      lastLoginAt: at(u.lastLoginAt),
      createdAt: new Date(u.createdAt),
    }))
  );
  await Category.insertMany(seed.categories.map((c) => ({ _id: c.id, name: c.name })));
  await Product.insertMany(seed.products.map(({ id, ...p }) => ({ _id: id, ...p, images: p.images.map((img) => ({ ...img })) })));
  /*
   * Customers go in as the pre-B4 plaintext shape and the B4 migration encrypts them, so every
   * seed runs the migration (and the fixture's two records sharing Sneha's number show its
   * legacy-duplicate path). The sample ID image becomes a real private object, so "View" works.
   */
  const oid = (id: string) => new mongoose.Types.ObjectId(id);
  const sampleIdKey = await storeSampleIdProof(seed.customers.flatMap((c) => c.idProofs)[0]?.url);
  await Customer.collection.insertMany(
    seed.customers.map((c) => ({
      _id: oid(c.id),
      name: c.name,
      ...(c.phone ? { phone: c.phone, phoneKey: phoneKey(c.phone) } : {}),
      ...(c.email ? { email: c.email } : {}),
      ...(c.notes ? { notes: c.notes } : {}),
      ...(c.measurements ? { measurements: c.measurements } : {}),
      ...(c.measuredOn ? { measuredOn: dayToDate(c.measuredOn) } : {}),
      measurementHistory: c.measurementHistory.map((m) => ({ measuredOn: dayToDate(m.measuredOn), values: m.values, recordedBy: oid(m.recordedById), recordedAt: new Date(m.recordedAt) })),
      idProofs: c.idProofs.map((p) => ({
        _id: oid(p.id),
        kind: p.kind,
        fileName: p.fileName,
        contentType: sampleIdKey ? 'image/webp' : p.contentType,
        size: p.size,
        storageKey: sampleIdKey ?? `seed/id-proofs/${c.id}/${p.id}`,
        uploadedBy: oid(p.uploadedById),
        uploadedAt: new Date(p.uploadedAt),
      })),
      createdAt: new Date(c.createdAt),
      updatedAt: new Date(c.createdAt),
    }))
  );
  const migrated = await encryptLegacyCustomers();
  console.log(`Customers encrypted: ${migrated.encrypted} (${migrated.legacyDuplicates} legacy phone duplicate), plaintext left: ${await plaintextCustomerCount()}`);

  /* bookings: windows are derived by the Booking hook from the return and completion days */
  const bookingById = new Map(seed.bookings.map((b) => [b.id, b]));
  const tz = seed.settings.timezone;
  const returnDay = (bookingId: string, lineIndex: number, returnedAt?: string) =>
    seed.returns.find((r) => r.bookingId === bookingId && r.lineIndex === lineIndex)?.returnDate ?? (returnedAt ? toStoreDay(new Date(returnedAt), tz) : undefined);
  await Booking.insertMany(
    seed.bookings.map((b) => ({
      _id: b.id,
      bookingNumber: b.bookingNumber,
      orderId: b.orderId,
      customerId: b.customerId,
      status: b.status,
      lines: b.lines.map((l, i) => ({
        productId: l.productId,
        nameSnapshot: l.name,
        qty: l.qty,
        unitPrice: l.unitPrice,
        depositAmount: l.depositAmount,
        bufferDays: l.bufferDays,
        priceUnit: l.priceUnit,
        rentalDays: l.rentalDays,
        lineTotal: l.lineTotal,
        startDate: dayToDate(l.startDate),
        endDate: dayToDate(l.endDate),
        blockedFrom: dayToDate(l.blockedFrom),
        blockedUntil: dayToDate(l.blockedUntil),
        returnedAt: at(l.returnedAt),
        returnedOn: l.returnedAt ? dayToDate(returnDay(b.id, i, l.returnedAt)!) : undefined,
        condition: l.condition,
      })),
      extensions: (b.extensions ?? []).map((e) => ({ fromEnd: dayToDate(e.fromEnd), toEnd: dayToDate(e.toEnd), by: e.byId, at: new Date(e.at), fee: e.fee })),
      pickup: b.pickup ? { at: new Date(b.pickup.at), by: b.pickup.byId, idChecked: b.pickup.idChecked, idNote: b.pickup.idNote, photoKeys: b.pickup.photos.map((_, i) => `seed/bookings/${b.id}/pickup-${i}`), note: b.pickup.note, overrideReason: b.pickup.overrideReason } : undefined,
      cancellation: b.cancellation ? { at: new Date(b.cancellation.at), by: b.cancellation.byId, reason: b.cancellation.reason, note: b.cancellation.note } : undefined,
      notes: b.notes,
      completedAt: at(b.completedAt),
      completedOn: b.completedAt ? dayToDate(toStoreDay(new Date(b.completedAt), tz)) : undefined,
      createdBy: seed.orders.find((o) => o.id === b.orderId)?.createdById ?? seed.users[0]!.id,
      createdAt: new Date(b.createdAt),
    }))
  );

  // The derived windows must match the fixtures' (check:availability uses those).
  const stored = await Booking.find({}, { lines: 1 }).lean<{ _id: unknown; lines: { blockedFrom: Date; blockedUntil: Date }[] }[]>();
  const drift = stored.flatMap((b) =>
    b.lines
      .map((l, i) => ({ l, f: bookingById.get(String(b._id))!.lines[i]!, i }))
      .filter(({ l, f }) => dateToDay(l.blockedFrom) !== f.blockedFrom || dateToDay(l.blockedUntil) !== f.blockedUntil)
      .map(({ l, f, i }) => `${bookingById.get(String(b._id))!.bookingNumber} line ${i}: fixture ${f.blockedFrom}..${f.blockedUntil}, derived ${dateToDay(l.blockedFrom)}..${dateToDay(l.blockedUntil)}`)
  );
  if (drift.length) console.warn(`Window differences (${drift.length}):\n  ${drift.slice(0, 10).join('\n  ')}`);

  /* orders: seed orders have no snapshot, so derive the checkout-time totals like the mock does */
  await Order.insertMany(
    seed.orders.map((o) => {
      const lines = o.bookingIds.flatMap((id) => bookingById.get(id)?.lines ?? []);
      const t = invoiceTotals({ lines: [...saleLineAmounts(o.saleLines, o.totals), ...rentalLineAmounts(lines, o.totals)] });
      const totals = o.totals ?? { subtotal: t.charges, discount: 0, tax: 0, total: t.charges, depositDue: t.depositDue };
      return {
        _id: o.id,
        kind: o.kind,
        number: o.number,
        customerId: o.customerId,
        saleLines: o.saleLines.map((l) => ({ productId: l.productId, nameSnapshot: l.name, qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, tax: l.tax })),
        bookingIds: o.bookingIds,
        totals: { ...totals, taxMode: seed.settings.tax.mode, taxRate: null },
        discountReason: o.discountReason,
        status: o.status,
        termsVersion: o.kind === 'rental' ? (o.termsVersion ?? seed.settings.terms.version) : undefined,
        idempotencyKey: `seed:${o.id}`,
        createdBy: o.createdById,
        salesStaffId: o.salesStaffId,
        createdAt: new Date(o.createdAt),
      };
    })
  );

  /* money (append-only: inserted once) */
  await Payment.insertMany(
    seed.payments.map((p) => ({ _id: p.id, orderId: p.orderId, bookingId: p.bookingId, kind: p.kind, direction: p.direction, amount: p.amount, method: p.method, reference: p.reference, note: p.note, takenBy: p.takenById, at: new Date(p.at), receiptId: p.receiptId }))
  );
  await Receipt.insertMany(
    seed.receipts.map((r) => {
      const ps = seed.payments.filter((p) => p.receiptId === r.id);
      return { _id: r.id, number: r.number, bookingId: r.bookingId, orderId: r.orderId, paymentIds: ps.map((p) => p.id), total: ps.reduce((n, p) => n + p.amount, 0), at: new Date(r.at), takenBy: r.takenById };
    })
  );
  await ReturnRecord.insertMany(
    seed.returns.map((r) => ({
      bookingId: r.bookingId,
      lineIndex: r.lineIndex,
      returnDate: dayToDate(r.returnDate),
      returnedAt: new Date(r.returnedAt),
      condition: r.condition,
      damageNotes: r.damageNotes,
      photoKeys: r.photos.map((_, i) => `seed/returns/${r.bookingId}/${r.lineIndex}-${i}`),
      lateDays: r.lateDays,
      lateFee: r.lateFee,
      damageCharge: r.damageCharge,
      depositRefunded: r.depositRefunded,
      processedBy: r.processedById,
    }))
  );
  await AuditLog.insertMany(
    seed.audit.map((a) => ({
      at: new Date(a.at),
      actorType: a.actorId === SYSTEM_ACTOR ? 'system' : 'user',
      actorId: a.actorId === SYSTEM_ACTOR ? undefined : a.actorId,
      action: a.action,
      entity: a.entity,
      entityId: a.entityId,
      before: a.before === undefined ? undefined : redact(a.before),
      after: a.after === undefined ? undefined : redact(a.after),
      reason: a.reason,
    }))
  );

  /* counters (D-193): the last number issued per series this year */
  await Counter.insertMany([
    { _id: `invoice:${year}`, seq: seed.settings.invoice.nextNumber - 1 },
    ...Object.entries(seed.counters.booking).map(([y, seq]) => ({ _id: `booking:${y}`, seq })),
    ...Object.entries(seed.counters.receipt).map(([y, seq]) => ({ _id: `receipt:${y}`, seq })),
  ]);

  const counts = Object.fromEntries(
    await Promise.all((await mongoose.connection.db!.collections()).map(async (c) => [c.collectionName, await c.countDocuments()] as const))
  );
  console.log(`Seeded (store today ${seed.today}):`, counts);
  console.log('Seed users: owner@bridalvault.test (Admin), staff@bridalvault.test (Staff). Password: SEED_PASSWORD or the default in this file.');
}

/** The fixture's sample ID (an SVG data URL) as a WebP in the private bucket, like a real upload. Null when storage isn't reachable. */
async function storeSampleIdProof(dataUrl: string | undefined): Promise<string | null> {
  if (!dataUrl?.startsWith('data:image/svg+xml')) return null;
  try {
    const svg = decodeURIComponent(dataUrl.slice(dataUrl.indexOf(',') + 1));
    const webp = await sharp(Buffer.from(svg)).webp({ quality: 82 }).toBuffer();
    const key = `id-proofs/${randomBytes(16).toString('hex')}.webp`;
    await (await objectStore()).put('private', key, webp, 'image/webp');
    return key;
  } catch (e) {
    console.warn(`Sample ID proof not stored (${e instanceof Error ? e.message : 'storage unavailable'}); its View link will 404.`);
    return null;
  }
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
