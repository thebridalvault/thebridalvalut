import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { DELETE as deviceDelete, PATCH as devicePatch } from '@/app/api/devices/[id]/route';
import { POST as deviceCode } from '@/app/api/devices/[id]/code/route';
import { POST as devicePair } from '@/app/api/devices/pair/route';
import { GET as devicesGet, POST as devicesPost } from '@/app/api/devices/route';
import { GET as catalogueGet } from '@/app/api/kiosk/catalogue/route';
import { POST as exitPost } from '@/app/api/kiosk/exit/route';
import { GET as facetsGet } from '@/app/api/kiosk/facets/route';
import { GET as featuredGet } from '@/app/api/kiosk/featured/route';
import { GET as availabilityGet } from '@/app/api/kiosk/products/[id]/availability/route';
import { GET as productGet } from '@/app/api/kiosk/products/[id]/route';
import { GET as kioskSettingsGet } from '@/app/api/kiosk/settings/route';
import { POST as kioskWishlistPost } from '@/app/api/kiosk/wishlists/route';
import { POST as claimPost } from '@/app/api/wishlists/[code]/claim/route';
import { POST as dismissPost } from '@/app/api/wishlists/[code]/dismiss/route';
import { GET as wishlistGet } from '@/app/api/wishlists/[code]/route';
import { GET as queueGet } from '@/app/api/wishlists/route';
import { addDays, dayToDate, toStoreDay } from '@/lib/dates';
import { AuditLog } from '@/models/AuditLog';
import { Booking } from '@/models/Booking';
import { Category } from '@/models/Category';
import { KioskDevice } from '@/models/KioskDevice';
import { Product } from '@/models/Product';
import { StoreSettingsModel } from '@/models/StoreSettings';
import { User } from '@/models/User';
import { Wishlist } from '@/models/Wishlist';
import type { UserActor } from './actor';
import { hashSecret, randomToken, sha256 } from './crypto';
import { DEVICE_COOKIE_PATHS, deviceCookies } from './devices';
import { resetEnvCache } from './env';
import { KIOSK_IMAGE_FIELDS, KIOSK_PRODUCT_FIELDS } from './kiosk';
import { invalidateStoreSettings } from './settings';
import { startTestDb } from './test/mongo';
import { admin, read, request, staff, useTestSessions } from './test/requests';

/*
 * B6 definition of done: catalogue responses carry exactly the public fields; a revoked device is
 * refused on its next request; expired or guessed codes fail and guessing is throttled (pairing
 * codes and wishlist codes). Plus single-use pairing under a race, the cookie's attributes, hashes
 * only at rest, the sealed wishlist phone, claim races, the exit PIN lock, and the permission matrix.
 */

let db: Awaited<ReturnType<typeof startTestDb>>;

const steppedUp = (u: UserActor): UserActor => ({ ...u, stepUpAt: Date.now() });
const PHONE = '+91 98201 23456';
const TZ = 'Asia/Kolkata';
const today = () => toStoreDay(new Date(), TZ);

before(async () => {
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.HASH_PEPPER = 'b6-test-pepper-'.padEnd(40, 'x');
  resetEnvCache();
  db = await startTestDb();
  useTestSessions();
});
after(async () => {
  await db.stop();
  delete process.env.DATA_ENCRYPTION_KEY;
  delete process.env.HASH_PEPPER;
  delete process.env.TRUST_PROXY;
  resetEnvCache();
});
beforeEach(async () => {
  await db.reset();
  invalidateStoreSettings();
});

type Handler = (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;

interface CallOpts {
  method?: string;
  user?: UserActor;
  device?: string;
  body?: unknown;
  params?: Record<string, string>;
  headers?: Record<string, string>;
}

function call(handler: Handler, path: string, opts: CallOpts = {}) {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.device) headers.cookie = `tbv_device=${opts.device}`;
  const req = request(path, { method: opts.method ?? 'GET', user: opts.user, body: opts.body, headers });
  return handler(req, { params: Promise.resolve(opts.params ?? {}) }).then(read);
}

/** A paired kiosk, written directly (pairing has its own tests and a per-IP limit). */
async function pairedDevice(name = 'Front window') {
  const token = randomToken(32);
  const d = await KioskDevice.create({ name, deviceTokenHash: sha256(token), pairedAt: new Date(), createdBy: admin.id });
  return { id: String(d._id), token };
}

let skuSeq = 0;
async function category(name = 'Lehengas') {
  return (await Category.findOne({ name })) ?? Category.create({ name });
}
async function product(over: Record<string, unknown> = {}) {
  skuSeq += 1;
  const cat = await category();
  const p = await Product.create({
    name: `Ruby Lehenga ${skuSeq}`,
    sku: `SKU-${skuSeq}`,
    category: cat._id,
    description: 'Hand-embroidered silk.',
    tracking: 'unique',
    stockQty: 3,
    usableQty: 1,
    sellable: true,
    rentable: true,
    salePrice: 250_000,
    rentalPrice: 40_000,
    rentalPriceUnit: 'per_rental',
    depositAmount: 20_000,
    costPrice: 123_456,
    bufferDays: 2,
    size: 'M',
    colour: 'Ruby',
    tags: ['silk', 'bridal'],
    images: [{ url: 'https://cdn.example/p.webp', key: 'products/secret-key.webp', alt: 'Ruby lehenga', placeholder: 'data:image/webp;base64,AAAA', isPrimary: true }],
    showOnKiosk: true,
    ...over,
  });
  return String(p._id);
}

async function wishlistBody(over: Record<string, unknown> = {}) {
  const productId = await product();
  return { customerName: 'Aditi Rao', phone: PHONE, items: [{ productId, mode: 'rent', note: 'For the sangeet' }], ...over };
}

async function sendWishlist(device: string, body: unknown, key = crypto.randomUUID()) {
  return call(kioskWishlistPost, '/api/kiosk/wishlists', { method: 'POST', device, body, headers: { 'idempotency-key': key } });
}

const setCookies = (h: Headers) => h.getSetCookie();

describe('pairing (POST /api/devices, POST /api/devices/pair)', () => {
  test('Admin creates a device with a step-up; Staff can’t; the 8-digit code is stored only as a keyed hash', async () => {
    assert.equal((await call(devicesPost, '/api/devices', { method: 'POST', user: staff, body: { name: 'Tablet' } })).body.error.code, 'FORBIDDEN');
    assert.equal((await call(devicesPost, '/api/devices', { method: 'POST', user: admin, body: { name: 'Tablet' } })).body.error.code, 'STEP_UP_REQUIRED');
    const r = await call(devicesPost, '/api/devices', { method: 'POST', user: steppedUp(admin), body: { name: 'Tablet' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.pairingCode, /^\d{8}$/);
    const ttl = Date.parse(r.body.expiresAt) - Date.now();
    assert.ok(ttl > 9 * 60_000 && ttl <= 10 * 60_000, `valid 10 minutes (${ttl})`);
    assert.equal(r.body.device.pairingPending, true);
    const raw = await KioskDevice.collection.findOne({});
    const text = JSON.stringify(raw);
    assert.ok(!text.includes(r.body.pairingCode), 'no plaintext code');
    assert.ok(!text.includes(sha256(r.body.pairingCode)), 'not an unkeyed hash either');
    assert.equal(await AuditLog.countDocuments({ action: 'device.create' }), 1);
    assert.ok(!JSON.stringify(await AuditLog.find().lean()).includes(r.body.pairingCode));
  });

  test('a code pairs once: httpOnly SameSite=Strict cookies on /kiosk and /api/kiosk; only the token’s hash is stored', async () => {
    const { body } = await call(devicesPost, '/api/devices', { method: 'POST', user: steppedUp(admin), body: { name: 'Tablet' } });
    const r = await call(devicePair, '/api/devices/pair', { method: 'POST', body: { code: `${body.pairingCode.slice(0, 4)} ${body.pairingCode.slice(4)}` } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body, { device: { id: body.device.id, name: 'Tablet' } });
    const cookies = setCookies(r.headers);
    assert.equal(cookies.length, 2);
    const paths = cookies.map((c) => /Path=([^;]+)/.exec(c)![1]).sort();
    assert.deepEqual(paths, [...DEVICE_COOKIE_PATHS].sort());
    for (const c of cookies) {
      assert.match(c, /HttpOnly/);
      assert.match(c, /SameSite=Strict/);
      assert.match(c, /Max-Age=\d+/);
    }
    const token = /^tbv_device=([^;]+)/.exec(cookies[0]!)![1]!;
    assert.ok(token.length >= 43, '256-bit token');
    const raw = (await KioskDevice.collection.findOne({}))!;
    assert.equal(raw.deviceTokenHash, sha256(token));
    assert.ok(!JSON.stringify(raw).includes(token));
    assert.equal(raw.pairingCodeHash, undefined, 'code removed once used');
    // The cookie works; the same code doesn't twice.
    assert.equal((await call(kioskSettingsGet, '/api/kiosk/settings', { device: token })).status, 200);
    const again = await call(devicePair, '/api/devices/pair', { method: 'POST', body: { code: body.pairingCode } });
    assert.equal(again.body.error.code, 'PAIRING_CODE_INVALID');
    assert.equal(setCookies(again.headers).length, 0);
  });

  test('Secure is set over https and in production', () => {
    process.env.APP_URL = 'https://shop.example';
    resetEnvCache();
    try {
      for (const c of deviceCookies('x'.repeat(43))) assert.match(c, /; Secure/);
    } finally {
      delete process.env.APP_URL;
      resetEnvCache();
    }
  });

  test('two tablets racing with one code: exactly one pairs', async () => {
    const { body } = await call(devicesPost, '/api/devices', { method: 'POST', user: steppedUp(admin), body: { name: 'Tablet' } });
    const rs = await Promise.all([1, 2, 3].map(() => call(devicePair, '/api/devices/pair', { method: 'POST', body: { code: body.pairingCode } })));
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 400, 400]);
  });

  test('an expired code fails', async () => {
    const { body } = await call(devicesPost, '/api/devices', { method: 'POST', user: steppedUp(admin), body: { name: 'Tablet' } });
    await KioskDevice.updateOne({ _id: body.device.id }, { $set: { pairingExpiresAt: new Date(Date.now() - 1000) } });
    const r = await call(devicePair, '/api/devices/pair', { method: 'POST', body: { code: body.pairingCode } });
    assert.equal(r.body.error.code, 'PAIRING_CODE_INVALID');
    assert.equal((await call(devicesGet, '/api/devices', { user: admin })).body.items[0].pairingPending, false);
  });

  test('guessing is throttled per IP: after 5 tries even the right code gets 429', async () => {
    const { body } = await call(devicesPost, '/api/devices', { method: 'POST', user: steppedUp(admin), body: { name: 'Tablet' } });
    const wrong = body.pairingCode === '00000000' ? '11111111' : '00000000';
    for (let i = 0; i < 5; i++) assert.equal((await call(devicePair, '/api/devices/pair', { method: 'POST', body: { code: wrong } })).body.error.code, 'PAIRING_CODE_INVALID');
    const r = await call(devicePair, '/api/devices/pair', { method: 'POST', body: { code: body.pairingCode } });
    assert.equal(r.status, 429);
    assert.ok(Number(r.headers.get('retry-after')) > 0);
    assert.equal(await AuditLog.countDocuments({ action: 'device.pair', outcome: 'failure' }), 5);
  });

  test('…and across IPs: 60 tries per 15 minutes in all', async () => {
    process.env.TRUST_PROXY = 'true';
    resetEnvCache();
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 61; i++) {
        const req = request('/api/devices/pair', { method: 'POST', body: { code: '00000000' }, headers: { 'x-forwarded-for': `10.0.${Math.floor(i / 4)}.${i % 4}` } });
        statuses.push((await devicePair(req)).status);
      }
      assert.ok(statuses.slice(0, 60).every((s) => s === 400));
      assert.equal(statuses[60], 429);
    } finally {
      delete process.env.TRUST_PROXY;
      resetEnvCache();
    }
  });

  test('a new code for a device replaces the old tablet when used', async () => {
    const old = await pairedDevice();
    const r = await call(deviceCode, '/', { method: 'POST', user: steppedUp(admin), params: { id: old.id } });
    assert.equal(r.status, 201);
    assert.equal((await call(kioskSettingsGet, '/api/kiosk/settings', { device: old.token })).status, 200, 'old tablet works until the code is used');
    const p = await call(devicePair, '/api/devices/pair', { method: 'POST', body: { code: r.body.pairingCode } });
    assert.equal(p.status, 200);
    assert.equal((await call(kioskSettingsGet, '/api/kiosk/settings', { device: old.token })).body.error.code, 'DEVICE_REVOKED');
  });
});

describe('revocation and device scope', () => {
  test('a revoked device is refused on its next request', async () => {
    const d = await pairedDevice();
    assert.equal((await call(catalogueGet, '/api/kiosk/catalogue', { device: d.token })).status, 200);
    assert.equal((await call(deviceDelete, '/', { method: 'DELETE', user: admin, params: { id: d.id } })).body.error.code, 'STEP_UP_REQUIRED');
    const del = await call(deviceDelete, '/', { method: 'DELETE', user: steppedUp(admin), params: { id: d.id } });
    assert.equal(del.status, 204);
    for (const [h, path] of [
      [catalogueGet, '/api/kiosk/catalogue'],
      [kioskSettingsGet, '/api/kiosk/settings'],
      [facetsGet, '/api/kiosk/facets'],
    ] as const) {
      const r = await call(h, path, { device: d.token });
      assert.equal(r.status, 401);
      assert.equal(r.body.error.code, 'DEVICE_REVOKED');
    }
    assert.equal((await sendWishlist(d.token, await wishlistBody())).body.error.code, 'DEVICE_REVOKED');
    assert.equal(await AuditLog.countDocuments({ action: 'device.revoke', entityId: d.id }), 1);
    // Again is harmless; unknown is 404.
    assert.equal((await call(deviceDelete, '/', { method: 'DELETE', user: steppedUp(admin), params: { id: d.id } })).status, 204);
    assert.equal((await call(deviceDelete, '/', { method: 'DELETE', user: steppedUp(admin), params: { id: String(new mongoose.Types.ObjectId()) } })).status, 404);
  });

  test('no cookie, an unknown cookie or a short one → DEVICE_REVOKED; lastSeenAt is kept fresh', async () => {
    assert.equal((await call(catalogueGet, '/api/kiosk/catalogue')).body.error.code, 'DEVICE_REVOKED');
    assert.equal((await call(catalogueGet, '/api/kiosk/catalogue', { device: randomToken(32) })).body.error.code, 'DEVICE_REVOKED');
    assert.equal((await call(catalogueGet, '/api/kiosk/catalogue', { device: 'abc' })).body.error.code, 'DEVICE_REVOKED');
    const d = await pairedDevice();
    await KioskDevice.updateOne({ _id: d.id }, { $set: { lastSeenAt: new Date(Date.now() - 3_600_000) } });
    await call(kioskSettingsGet, '/api/kiosk/settings', { device: d.token });
    const seen = (await KioskDevice.findById(d.id).lean())!.lastSeenAt!;
    assert.ok(Date.now() - seen.getTime() < 10_000);
  });

  test('a device reads only the kiosk: staff routes and device management refuse it', async () => {
    const d = await pairedDevice();
    assert.equal((await call(queueGet, '/api/wishlists', { device: d.token })).body.error.code, 'UNAUTHENTICATED');
    assert.equal((await call(devicesGet, '/api/devices', { device: d.token })).body.error.code, 'UNAUTHENTICATED');
  });

  test('device list: Admin only, no hashes or codes', async () => {
    await pairedDevice('A');
    await call(devicesPost, '/api/devices', { method: 'POST', user: steppedUp(admin), body: { name: 'B' } });
    assert.equal((await call(devicesGet, '/api/devices', { user: staff })).status, 403);
    const r = await call(devicesGet, '/api/devices', { user: admin });
    assert.equal(r.status, 200);
    assert.equal(r.body.items.length, 2);
    for (const d of r.body.items) assert.deepEqual(Object.keys(d).filter((k) => /hash|code|token/i.test(k)), []);
    const renamed = await call(devicePatch, '/', { method: 'PATCH', user: admin, params: { id: r.body.items[0].id }, body: { name: 'Fitting room' } });
    assert.equal(renamed.body.device.name, 'Fitting room');
  });
});

describe('catalogue: public fields only', () => {
  const EXACT = [...KIOSK_PRODUCT_FIELDS].sort();

  test('the catalogue, featured and product answers carry exactly the public field list', async () => {
    const d = await pairedDevice();
    const id = await product({ featured: true });
    const c = await call(catalogueGet, '/api/kiosk/catalogue', { device: d.token });
    assert.equal(c.status, 200);
    assert.equal(c.headers.get('cache-control'), 'private, max-age=30');
    const one = c.body.items[0];
    assert.deepEqual(Object.keys(one).sort(), EXACT);
    for (const img of one.images) assert.deepEqual(Object.keys(img).sort(), [...KIOSK_IMAGE_FIELDS].sort());
    assert.deepEqual(Object.keys((await call(productGet, '/', { device: d.token, params: { id } })).body.product).sort(), EXACT);
    assert.deepEqual(Object.keys((await call(featuredGet, '/', { device: d.token })).body.items[0]).sort(), EXACT);
    const text = JSON.stringify([c.body, (await call(productGet, '/', { device: d.token, params: { id } })).body]);
    for (const secret of ['SKU-', 'stockQty', 'usableQty', 'costPrice', '123456', 'depositAmount', 'bufferDays', 'barcode', 'secret-key', 'status', 'version', 'availabilityRev', 'showOnKiosk', 'featured']) {
      assert.ok(!text.includes(secret), `leaked ${secret}`);
    }
  });

  test('prices go only when Settings show them', async () => {
    const d = await pairedDevice();
    const id = await product();
    await StoreSettingsModel.updateOne({ _id: 'store' }, { $set: { kiosk: { showPrices: false, idleSeconds: 60 } } }, { upsert: true });
    invalidateStoreSettings();
    const item = (await call(catalogueGet, '/api/kiosk/catalogue', { device: d.token })).body.items[0];
    assert.deepEqual(Object.keys(item).sort(), EXACT.filter((k) => k !== 'salePrice' && k !== 'rentalPrice'));
    assert.equal((await call(productGet, '/', { device: d.token, params: { id } })).body.product.rentalPrice, undefined);
    assert.equal((await call(facetsGet, '/', { device: d.token })).body.price, undefined);
  });

  test('hidden, inactive and out-of-use products stay off the kiosk', async () => {
    const d = await pairedDevice();
    const shown = await product();
    const hidden = [await product({ showOnKiosk: false }), await product({ status: 'archived' }), await product({ usableQty: 0 }), await product({ status: 'out_of_service' })];
    const c = await call(catalogueGet, '/api/kiosk/catalogue', { device: d.token });
    assert.deepEqual(c.body.items.map((p: { id: string }) => p.id), [shown]);
    assert.equal(c.body.total, 1);
    for (const id of hidden) assert.equal((await call(productGet, '/', { device: d.token, params: { id } })).status, 404);
    assert.equal((await call(facetsGet, '/', { device: d.token })).body.categories[0].count, 1);
  });

  test('filters, search and sort', async () => {
    const d = await pairedDevice();
    const a = await product({ name: 'Ivory Veil', colour: 'Ivory', tags: ['tulle'], rentable: false, rentalPrice: undefined, salePrice: 9_000 });
    const b = await product({ name: 'Ruby Lehenga', colour: 'Ruby', salePrice: 300_000, rentalPrice: 50_000 });
    const q = async (query: string) => (await call(catalogueGet, `/api/kiosk/catalogue?${query}`, { device: d.token })).body.items.map((p: { id: string }) => p.id);
    assert.deepEqual(await q('mode=rent'), [b]);
    assert.deepEqual(await q('colour=ivory'), [a]);
    assert.deepEqual(await q('q=lehengas ruby'), [b], 'category name and colour words');
    assert.deepEqual(await q('tag=TULLE'), [a]);
    assert.deepEqual(await q('sort=price_asc'), [a, b]);
    assert.deepEqual(await q('sort=price_desc&mode=sale'), [b, a]);
    assert.deepEqual(await q('priceMin=10000&mode=sale'), [b]);
    assert.equal((await call(catalogueGet, '/api/kiosk/catalogue?q=(.*)%7B1000%7D', { device: d.token })).status, 200, 'regex input is escaped');
  });

  test('an Admin can preview the kiosk; Staff can’t; Admin preview can’t send a wishlist', async () => {
    await product();
    assert.equal((await call(catalogueGet, '/api/kiosk/catalogue', { user: admin })).status, 200);
    assert.equal((await call(catalogueGet, '/api/kiosk/catalogue', { user: staff })).body.error.code, 'FORBIDDEN');
    const r = await call(kioskWishlistPost, '/api/kiosk/wishlists', { method: 'POST', user: admin, body: await wishlistBody(), headers: { 'idempotency-key': crypto.randomUUID() } });
    assert.equal(r.status, 401);
  });
});

describe('date check (GET /api/kiosk/products/[id]/availability)', () => {
  async function reserve(productId: string, start: string, end: string) {
    await Booking.create({
      bookingNumber: `BK-T-${skuSeq}`,
      orderId: new mongoose.Types.ObjectId(),
      customerId: new mongoose.Types.ObjectId(),
      status: 'reserved',
      createdBy: admin.id,
      lines: [{ productId, nameSnapshot: 'Ruby', qty: 1, unitPrice: 40_000, depositAmount: 0, bufferDays: 2, priceUnit: 'per_rental', startDate: dayToDate(start), endDate: dayToDate(end) }],
    });
  }

  test('answers only free / booked / not rentable, with the buffer counted', async () => {
    const d = await pairedDevice();
    const id = await product();
    const t = today();
    await reserve(id, addDays(t, 5), addDays(t, 7)); // blocks t+5 … t+9 with the 2-day buffer
    const check = async (from: string, to: string) => call(availabilityGet, `/?from=${from}&to=${to}`, { device: d.token, params: { id } });
    const free = await check(addDays(t, 1), addDays(t, 2));
    assert.deepEqual(free.body, { from: addDays(t, 1), to: addDays(t, 2), status: 'free' });
    assert.equal((await check(addDays(t, 9), addDays(t, 10))).body.status, 'booked', 'inside the buffer');
    // A rental ending t+3 blocks to t+5 with its own buffer: it meets the booking.
    assert.equal((await check(addDays(t, 2), addDays(t, 3))).body.status, 'booked');
    assert.equal((await check(addDays(t, 10), addDays(t, 11))).body.status, 'free');
    const saleOnly = await product({ rentable: false, rentalPrice: undefined });
    assert.equal((await call(availabilityGet, `/?from=${t}&to=${t}`, { device: d.token, params: { id: saleOnly } })).body.status, 'not_rentable');
    assert.equal((await check(addDays(t, -1), t)).body.error.code, 'VALIDATION_FAILED');
    assert.equal((await check(t, addDays(t, 30))).body.error.code, 'VALIDATION_FAILED');
  });
});

describe('wishlists', () => {
  test('a device sends a list: 6-character code from the safe alphabet, 2 hours, phone sealed, same key → same list', async () => {
    const d = await pairedDevice();
    const body = await wishlistBody();
    const key = crypto.randomUUID();
    const r = await sendWishlist(d.token, body, key);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    assert.equal(r.body.qrPayload, `TBV-WL:${r.body.code}`);
    const ttl = Date.parse(r.body.expiresAt) - Date.now();
    assert.ok(ttl > 119 * 60_000 && ttl <= 120 * 60_000, `2 hours (${ttl})`);
    assert.deepEqual((await sendWishlist(d.token, body, key)).body, r.body);
    assert.equal(await Wishlist.countDocuments(), 1);
    const raw = JSON.stringify(await Wishlist.collection.findOne({}));
    assert.ok(!raw.includes('98201') && !raw.includes('23456'), 'no phone digits at rest');
    assert.equal((await sendWishlist(d.token, { ...body, items: [{ ...body.items[0], productId: String(new mongoose.Types.ObjectId()) }] }, key)).body.error.code, 'IDEMPOTENCY_KEY_REUSED');
  });

  test('gone items or a mode not offered → VALIDATION_FAILED with their ids; a past event date is refused', async () => {
    const d = await pairedDevice();
    const hidden = await product({ showOnKiosk: false });
    const saleOnly = await product({ rentable: false, rentalPrice: undefined });
    const ok = await product();
    const r = await sendWishlist(d.token, { customerName: 'A', phone: PHONE, items: [{ productId: hidden, mode: 'sale' }, { productId: saleOnly, mode: 'rent' }, { productId: ok, mode: 'rent' }] });
    assert.equal(r.status, 400);
    assert.deepEqual(r.body.error.details.unavailableProductIds.sort(), [hidden, saleOnly].sort());
    const past = await sendWishlist(d.token, await wishlistBody({ eventDate: addDays(today(), -1) }));
    assert.equal(past.body.error.details.issues[0].path[0], 'eventDate');
  });

  test('staff open a list by code: full phone, audited without the code', async () => {
    const d = await pairedDevice();
    const { body } = await sendWishlist(d.token, await wishlistBody());
    const r = await call(wishlistGet, '/', { user: staff, params: { code: body.code.toLowerCase() } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.wishlist.phone, PHONE);
    assert.equal(r.body.items[0].mode, 'rent');
    assert.equal(r.body.items[0].note, 'For the sangeet');
    assert.equal(r.body.items[0].available, true);
    assert.equal(r.body.items[0].product.costPrice, undefined, 'Staff get no cost');
    const rows = await AuditLog.find({ action: 'wishlist.lookup' }).lean();
    assert.equal(rows.length, 1);
    assert.ok(!JSON.stringify(rows).includes(body.code), 'the code isn’t logged');
    assert.ok(!JSON.stringify(rows).includes('98201'));
  });

  test('expired codes fail with WISHLIST_EXPIRED and leave the queue', async () => {
    const d = await pairedDevice();
    const { body } = await sendWishlist(d.token, await wishlistBody());
    await Wishlist.updateOne({ code: body.code }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await call(wishlistGet, '/', { user: staff, params: { code: body.code } })).body.error.code, 'WISHLIST_EXPIRED');
    assert.equal((await call(claimPost, '/', { method: 'POST', user: staff, params: { code: body.code } })).body.error.code, 'WISHLIST_EXPIRED');
    assert.equal((await call(queueGet, '/api/wishlists', { user: staff })).body.items.length, 0);
    assert.equal((await Wishlist.findOne({ code: body.code }).lean())!.status, 'expired');
  });

  test('guessed codes miss, and 30 misses lock lookups for that staff member (even a real code)', async () => {
    const d = await pairedDevice();
    const { body } = await sendWishlist(d.token, await wishlistBody());
    const guess = body.code === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA';
    assert.equal((await call(wishlistGet, '/', { user: staff, params: { code: 'not-a-code' } })).body.error.code, 'WISHLIST_NOT_FOUND');
    for (let i = 0; i < 30; i++) assert.equal((await call(wishlistGet, '/', { user: staff, params: { code: guess } })).status, 404);
    const locked = await call(wishlistGet, '/', { user: staff, params: { code: body.code } });
    assert.equal(locked.status, 429);
    assert.equal(locked.body.error.code, 'RATE_LIMITED');
    assert.equal((await call(wishlistGet, '/', { user: admin, params: { code: body.code } })).status, 200, 'per staff member');
    assert.equal(await AuditLog.countDocuments({ action: 'wishlist.lookup', outcome: 'failure' }), 30);
  });

  test('claim is atomic: four tills at once → one claims, three get WISHLIST_CLAIMED with who and when', async () => {
    const d = await pairedDevice();
    const { body } = await sendWishlist(d.token, await wishlistBody());
    const users = await Promise.all(['Farhan', 'Meera', 'Ravi', 'Tara'].map((name) => User.create({ name, email: `${name.toLowerCase()}@shop.test`, role: 'staff', status: 'active' })));
    const actors: UserActor[] = users.map((u) => ({ ...staff, id: String(u._id) }));
    const rs = await Promise.all(actors.map((user) => call(claimPost, '/', { method: 'POST', user, params: { code: body.code } })));
    assert.equal(rs.filter((r) => r.status === 200).length, 1);
    const lost = rs.filter((r) => r.status === 409);
    assert.equal(lost.length, 3);
    for (const r of lost) {
      assert.equal(r.body.error.code, 'WISHLIST_CLAIMED');
      assert.ok(r.body.error.details.claimedAt);
      assert.equal(r.body.error.message, `${r.body.error.details.claimedBy} already loaded this wishlist.`);
      assert.ok(['Farhan', 'Meera', 'Ravi', 'Tara'].includes(r.body.error.details.claimedBy));
    }
    // The winner can open it again (no order yet).
    const winner = actors[rs.findIndex((r) => r.status === 200)]!;
    assert.equal((await call(claimPost, '/', { method: 'POST', user: winner, params: { code: body.code } })).status, 200);
    assert.equal(await AuditLog.countDocuments({ action: 'wishlist.claim' }), 1);
    assert.equal((await call(dismissPost, '/', { method: 'POST', user: staff, params: { code: body.code } })).body.error.code, 'INVALID_TRANSITION');
  });

  test('dismiss: open → dismissed once; claiming it afterwards is INVALID_TRANSITION', async () => {
    const d = await pairedDevice();
    const { body } = await sendWishlist(d.token, await wishlistBody());
    assert.equal((await call(dismissPost, '/', { method: 'POST', user: staff, params: { code: body.code } })).status, 204);
    assert.equal((await call(dismissPost, '/', { method: 'POST', user: staff, params: { code: body.code } })).body.error.code, 'INVALID_TRANSITION');
    assert.equal((await call(claimPost, '/', { method: 'POST', user: admin, params: { code: body.code } })).body.error.code, 'INVALID_TRANSITION');
    assert.equal(await AuditLog.countDocuments({ action: 'wishlist.dismiss' }), 1);
  });

  test('the queue: first sent first, phones masked, same number and earlier claims flagged', async () => {
    const d = await pairedDevice();
    const shared = await product();
    const first = await sendWishlist(d.token, { customerName: 'Aditi', phone: PHONE, items: [{ productId: shared, mode: 'rent' }] });
    const second = await sendWishlist(d.token, { customerName: 'Ananya', phone: '098201 23456', items: [{ productId: shared, mode: 'rent' }, { productId: await product(), mode: 'sale' }] });
    const r = await call(queueGet, '/api/wishlists?status=open', { user: staff });
    assert.equal(r.status, 200);
    const [a, b] = r.body.items;
    assert.deepEqual([a.code, b.code], [first.body.code, second.body.code]);
    assert.deepEqual([a.position, b.position], [1, 2]);
    assert.equal(a.phone, '•••• 3456');
    assert.ok(!JSON.stringify(r.body).includes('98201'));
    assert.equal(a.sameNumberCount, 1, 'same last 10 digits');
    assert.equal(b.contested[0].productId, shared);
    assert.equal(b.contested[0].earlier.code, first.body.code);
    assert.equal(b.itemCount, 2);
    assert.deepEqual(Object.keys(b.thumbs[0]).sort(), ['alt', 'placeholder', 'url']);
    assert.equal((await call(queueGet, '/api/wishlists', { user: admin })).status, 200);
  });
});

describe('staff exit PIN (POST /api/kiosk/exit)', () => {
  test('wrong PINs count down; the 5th locks for 60 s, even for the right PIN; audited without the PIN', async () => {
    await StoreSettingsModel.updateOne({ _id: 'store' }, { $set: { kiosk: { showPrices: true, idleSeconds: 60, exitPinHash: await hashSecret('2468') } } }, { upsert: true });
    invalidateStoreSettings();
    const d = await pairedDevice();
    const exit = (pin: string) => call(exitPost, '/api/kiosk/exit', { method: 'POST', device: d.token, body: { pin } });
    assert.deepEqual((await exit('2468')).body, { ok: true });
    for (let left = 4; left >= 1; left--) {
      const r = await exit('1111');
      assert.equal(r.body.error.code, 'INVALID_PIN');
      assert.equal(r.body.error.details.attemptsLeft, left);
    }
    const fifth = await exit('1111');
    assert.equal(fifth.status, 429);
    assert.equal(fifth.body.error.details.retryAfterSec, 60);
    const right = await exit('2468');
    assert.equal(right.status, 429);
    assert.ok(right.body.error.details.retryAfterSec <= 60);
    assert.equal(await AuditLog.countDocuments({ action: 'kiosk.exit', outcome: 'failure' }), 5);
    assert.equal(await AuditLog.countDocuments({ action: 'kiosk.exit', outcome: 'success' }), 1);
    const audit = JSON.stringify(await AuditLog.find({ action: 'kiosk.exit' }).lean());
    assert.ok(!audit.includes('2468') && !audit.includes('1111'));
    // Another kiosk isn't locked.
    const other = await pairedDevice('Other');
    assert.equal((await call(exitPost, '/api/kiosk/exit', { method: 'POST', device: other.token, body: { pin: '2468' } })).status, 200);
  });
});

describe('permission matrix over every B6 endpoint', () => {
  test('anonymous, Staff, Admin and a device each get exactly their routes', async () => {
    const d = await pairedDevice();
    const id = await product();
    const { body: wl } = await sendWishlist(d.token, await wishlistBody());
    const t = today();
    type Row = { name: string; h: Handler; method?: string; params?: Record<string, string>; path?: string; body?: unknown; who: ('anon' | 'staff' | 'admin' | 'device')[] };
    const rows: Row[] = [
      { name: 'GET devices', h: devicesGet, who: ['admin'] },
      { name: 'POST devices', h: devicesPost, method: 'POST', body: { name: 'X' }, who: ['admin'] },
      { name: 'PATCH device', h: devicePatch, method: 'PATCH', params: { id: d.id }, body: { name: 'Y' }, who: ['admin'] },
      { name: 'POST device code', h: deviceCode, method: 'POST', params: { id: d.id }, who: ['admin'] },
      { name: 'kiosk settings', h: kioskSettingsGet, who: ['admin', 'device'] },
      { name: 'kiosk catalogue', h: catalogueGet, who: ['admin', 'device'] },
      { name: 'kiosk facets', h: facetsGet, who: ['admin', 'device'] },
      { name: 'kiosk featured', h: featuredGet, who: ['admin', 'device'] },
      { name: 'kiosk product', h: productGet, params: { id }, who: ['admin', 'device'] },
      { name: 'kiosk availability', h: availabilityGet, params: { id }, path: `/?from=${t}&to=${t}`, who: ['admin', 'device'] },
      { name: 'queue', h: queueGet, who: ['staff', 'admin'] },
      { name: 'wishlist by code', h: wishlistGet, params: { code: wl.code }, who: ['staff', 'admin'] },
    ];
    for (const r of rows) {
      for (const who of ['anon', 'staff', 'admin', 'device'] as const) {
        const res = await call(r.h, r.path ?? '/', {
          method: r.method,
          params: r.params,
          body: r.body,
          ...(who === 'staff' ? { user: staff } : who === 'admin' ? { user: steppedUp(admin) } : who === 'device' ? { device: d.token } : {}),
        });
        const allowed = r.who.includes(who);
        assert.equal(res.status < 400, allowed, `${r.name} as ${who}: ${res.status} ${JSON.stringify(res.body)}`);
        if (!allowed) assert.ok([401, 403].includes(res.status), `${r.name} as ${who}: ${res.status}`);
      }
    }
    // Pairing is public; device creation and wishlist sending are the only ways in, and the device can't manage devices.
    assert.equal((await call(devicePair, '/', { method: 'POST', body: { code: '12345678' } })).body.error.code, 'PAIRING_CODE_INVALID');
  });
});
