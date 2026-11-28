import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import mongoose from 'mongoose';
import '@/models';
import { POST as loginPost } from '@/app/api/auth/login/route';
import { POST as customersPost } from '@/app/api/customers/route';
import { POST as ordersPost } from '@/app/api/orders/route';
import { addDays, toStoreDay } from '@/lib/dates';
import { AuditLog } from '@/models/AuditLog';
import { Category } from '@/models/Category';
import { Customer } from '@/models/Customer';
import { Payment } from '@/models/Payment';
import { Product } from '@/models/Product';
import { Receipt } from '@/models/Receipt';
import { StoreSettingsModel } from '@/models/StoreSettings';
import { User } from '@/models/User';
import { appRole, migrateRole } from './db-roles';
import { assertLeastPrivilege, connectDb, disconnectDb } from './db';
import { applyCollectionValidators } from './db-validators';
import { EnvError, resetEnvCache } from './env';
import { hashPassword } from './password';
import { setRateLimitClock } from './rate-limit';
import { verifyDatabase } from './restore-check';
import { invalidateStoreSettings, SETTINGS_DEFAULTS } from './settings';
import { memoryStore, setObjectStore } from './storage';
import { read, request, staff, useTestSessions } from './test/requests';

/*
 * B8: the database users of docs/backend/database-hardening.md §3, proven on a real auth-enabled
 * replica set (SCRAM-SHA-256 only), with the roles exactly as `npm run db:roles` prints them:
 *   bv_migrate builds every index, the TTL and the validators, and can't read or write a document;
 *   bv_app runs sign-in, a customer save and a paid rental checkout (transaction, payments,
 *   receipt, audit) and is refused, by the server, any update or delete of audit rows, payments or
 *   receipts, any index, validator, collection or user change;
 *   bv_reports reads (and can run the restore check) but can't write;
 *   the app refuses to serve on a root connection.
 */

const DB = 'bridal_vault';
const ROOT_PW = randomBytes(12).toString('hex');
const PW = { bv_app: randomBytes(12).toString('hex'), bv_migrate: randomBytes(12).toString('hex'), bv_reports: randomBytes(12).toString('hex') };
const PASSWORD = 'Ivory-Lace-2026!';
const TZ = 'Asia/Kolkata';

let rs: MongoMemoryReplSet;
let root: MongoClient;

function uriFor(user: string, pw: string, extra = 'authMechanism=SCRAM-SHA-256') {
  const u = new URL(rs.getUri(DB));
  u.username = user;
  u.password = pw;
  u.search = `${u.search ? `${u.search}&` : '?'}authSource=admin&${extra}`;
  return u.toString();
}

const unauthorized = (e: unknown) => (e as { code?: number }).code === 13;

async function connectAs(user: keyof typeof PW, purpose: 'app' | 'migrate' = 'app') {
  await disconnectDb();
  if (purpose === 'migrate') process.env.MONGODB_MIGRATE_URI = uriFor(user, PW[user]);
  else process.env.MONGODB_URI = uriFor(user, PW[user]);
  resetEnvCache();
  await connectDb(purpose);
}

before(async () => {
  rs = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger', auth: { enable: true, customRootName: 'root', customRootPwd: ROOT_PW } } });
  root = await MongoClient.connect(uriFor('root', ROOT_PW));
  const adminDb = root.db('admin');
  for (const r of [appRole(DB), migrateRole(DB)]) await adminDb.command({ createRole: r.role, privileges: r.privileges, roles: r.roles });
  await adminDb.command({ createUser: 'bv_app', pwd: PW.bv_app, roles: [{ role: 'bv_app', db: 'admin' }], mechanisms: ['SCRAM-SHA-256'] });
  await adminDb.command({ createUser: 'bv_migrate', pwd: PW.bv_migrate, roles: [{ role: 'bv_migrate', db: 'admin' }], mechanisms: ['SCRAM-SHA-256'] });
  await adminDb.command({ createUser: 'bv_reports', pwd: PW.bv_reports, roles: [{ role: 'read', db: DB }], mechanisms: ['SCRAM-SHA-256'] });

  (process.env as Record<string, string>).NODE_ENV = 'test';
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.HASH_PEPPER = 'b8-db-pepper-'.padEnd(40, 'x');
  process.env.AUTH_SECRET = 'b8-db-auth-secret-'.padEnd(40, 'x');
  process.env.MONGODB_URI = uriFor('bv_app', PW.bv_app);
  setRateLimitClock(() => Date.UTC(2100, 0, 1, 12, 0, 30));
  setObjectStore(memoryStore());
  useTestSessions();
});
after(async () => {
  await disconnectDb();
  await root?.close();
  await rs?.stop();
  setObjectStore(null);
  for (const k of ['DATA_ENCRYPTION_KEY', 'HASH_PEPPER', 'AUTH_SECRET', 'MONGODB_MIGRATE_URI']) delete process.env[k];
  resetEnvCache();
});

describe('database users on an auth-enabled server (database-hardening.md §3)', () => {
  test('bv_migrate builds every collection, index (incl. the audit TTL) and validator, and can’t touch documents', async () => {
    await connectAs('bv_migrate', 'migrate');
    for (const m of Object.values(mongoose.models)) await m.syncIndexes();
    assert.deepEqual((await applyCollectionValidators()).sort(), ['bookings', 'payments']);
    const ttl = (await AuditLog.collection.indexes()).find((i) => Object.keys(i.key).join() === 'at');
    assert.ok(ttl?.expireAfterSeconds);
    await assert.rejects(Customer.collection.insertOne({ name: 'x' }), unauthorized);
    await assert.rejects(Customer.collection.findOne({}), unauthorized);
    await assert.rejects(mongoose.connection.db!.dropCollection('bookings'), unauthorized);
  });

  test('bv_app runs sign-in, a customer save and a paid rental checkout', async () => {
    await connectAs('bv_app');
    await assertLeastPrivilege(mongoose.connection);
    await StoreSettingsModel.create({ ...SETTINGS_DEFAULTS, _id: 'store', timezone: TZ });
    invalidateStoreSettings();
    await User.create({ _id: staff.id, name: 'Priya Sharma', email: 'staff@bridalvault.test', role: 'staff', status: 'active', passwordHash: await hashPassword(PASSWORD), passwordChangedAt: new Date() });

    const login = await read(await loginPost(request('/api/auth/login', { method: 'POST', body: { email: 'staff@bridalvault.test', password: PASSWORD } })));
    assert.equal(login.status, 200, JSON.stringify(login.body));

    const made = await read(await customersPost(request('/api/customers', { method: 'POST', user: staff, body: { name: 'Aditi Rao', phone: '+91 98201 23456' } })));
    assert.equal(made.status, 200, JSON.stringify(made.body));

    const category = await Category.create({ name: 'Gowns' });
    const product = await Product.create({ name: 'Ivory gown', sku: 'SKU-DB-1', category: category._id, tracking: 'unique', stockQty: 1, usableQty: 1, rentable: true, sellable: false, rentalPrice: 10_000, rentalPriceUnit: 'per_rental', bufferDays: 2, status: 'active' });
    const today = toStoreDay(new Date(), TZ);
    const body = { customerId: made.body.customer.id, lines: [{ type: 'rental', productId: String(product._id), qty: 1, startDate: addDays(today, 3), endDate: addDays(today, 5) }], payments: [{ kind: 'rental', method: 'Cash', amount: 4_000 }], termsAccepted: true };
    const order = await read(await ordersPost(request('/api/orders', { method: 'POST', user: staff, body, headers: { 'idempotency-key': randomUUID() } })));
    assert.equal(order.status, 201, JSON.stringify(order.body));
    assert.equal(await Payment.countDocuments(), 1);
    assert.ok((await Receipt.countDocuments()) >= 1);
    assert.ok((await AuditLog.countDocuments()) >= 3);
  });

  test('bv_app is refused, by the server, every change to audit rows, payments and receipts, and every schema or user change', async () => {
    const db = mongoose.connection.db!;
    // Raw driver calls: no Mongoose hooks in the way, only the database's grants.
    await assert.rejects(AuditLog.collection.updateOne({}, { $set: { action: 'tampered' } }), unauthorized);
    await assert.rejects(AuditLog.collection.deleteMany({}), unauthorized);
    await assert.rejects(AuditLog.collection.findOneAndUpdate({}, { $set: { outcome: 'success' } }), unauthorized);
    await assert.rejects(Payment.collection.updateOne({}, { $set: { amount: 1 } }), unauthorized);
    await assert.rejects(Payment.collection.deleteOne({}), unauthorized);
    await assert.rejects(Receipt.collection.deleteMany({}), unauthorized);
    await assert.rejects(Customer.collection.createIndex({ name: 1 }), unauthorized);
    await assert.rejects(db.command({ collMod: 'payments', validator: {} }), unauthorized);
    await assert.rejects(db.dropCollection('bookings'), unauthorized);
    await assert.rejects(db.command({ createUser: 'intruder', pwd: 'x'.repeat(20), roles: [{ role: 'readWrite', db: DB }] }), unauthorized);
    await assert.rejects(mongoose.connection.getClient().db('other').collection('x').findOne({}), unauthorized);
    // What the app may do with them: add and read.
    await AuditLog.create([{ at: new Date(), action: 'b8.check', actorType: 'system', entity: 'test' }]);
    assert.ok(await AuditLog.exists({ action: 'b8.check' }));
  });

  test('bv_reports reads, runs the restore check, and can’t write', async () => {
    await connectAs('bv_reports');
    const r = await verifyDatabase();
    assert.ok(r.ok, JSON.stringify(r.checks.filter((c) => !c.ok)));
    await assert.rejects(Customer.collection.insertOne({ name: 'x' }), unauthorized);
    await assert.rejects(Customer.collection.updateMany({}, { $set: { name: 'x' } }), unauthorized);
  });

  test('the app refuses to serve on a root or unauthenticated connection, and users accept only SCRAM-SHA-256', async () => {
    const asRoot = await mongoose.createConnection(uriFor('root', ROOT_PW)).asPromise();
    try {
      await assert.rejects(assertLeastPrivilege(asRoot), (e) => e instanceof EnvError && /root/.test(e.message));
    } finally {
      await asRoot.close();
    }
    const anonymous = await mongoose.createConnection(rs.getUri(DB)).asPromise();
    try {
      await assert.rejects(assertLeastPrivilege(anonymous), (e) => e instanceof EnvError && /unauthenticated/.test(e.message));
    } finally {
      await anonymous.close();
    }
    const sha1 = new MongoClient(uriFor('bv_app', PW.bv_app, 'authMechanism=SCRAM-SHA-1'), { serverSelectionTimeoutMS: 3_000 });
    await assert.rejects(sha1.connect());
    await sha1.close();
  });
});
