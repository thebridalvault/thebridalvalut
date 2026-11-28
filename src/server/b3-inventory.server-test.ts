import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { POST as availabilityCheck } from '@/app/api/availability/check/route';
import { DELETE as categoryDelete, PATCH as categoryPatch } from '@/app/api/categories/[id]/route';
import { GET as categoriesGet, POST as categoriesPost } from '@/app/api/categories/route';
import { GET as productAvailabilityGet } from '@/app/api/products/[id]/availability/route';
import { DELETE as productDelete, GET as productGet, PATCH as productPatch } from '@/app/api/products/[id]/route';
import { POST as bulkPost } from '@/app/api/products/bulk/route';
import { GET as barcodeGet } from '@/app/api/products/by-barcode/[code]/route';
import { GET as facetsGet } from '@/app/api/products/facets/route';
import { GET as labelsGet } from '@/app/api/products/labels/route';
import { GET as productsGet, POST as productsPost } from '@/app/api/products/route';
import { POST as completePost } from '@/app/api/uploads/[uploadId]/complete/route';
import { POST as presignPost } from '@/app/api/uploads/presign/route';
import { addDays, dayToDate, toStoreDay, type IsoDay } from '@/lib/dates';
import { AuditLog } from '@/models/AuditLog';
import { Booking } from '@/models/Booking';
import { Category } from '@/models/Category';
import { Customer } from '@/models/Customer';
import { Order } from '@/models/Order';
import { Product } from '@/models/Product';
import { Upload } from '@/models/Upload';
import { TAX_MODES } from '@/validators/settings';
import type { UserActor } from './actor';
import { getAvailability } from './availability';
import { invalidateStoreSettings } from './settings';
import { memoryStore, setObjectStore, type MemoryStore } from './storage';
import { startTestDb } from './test/mongo';
import { admin, read, request, staff, useTestSessions } from './test/requests';

/*
 * B3 definition of done: the permission matrix over every inventory endpoint, stale edits
 * answer 409, oversized or non-image uploads are refused, re-encoded photos carry no EXIF, the
 * availability endpoints agree with getAvailability(), plus the money, audit, duplicate and
 * booking rules the handlers enforce. Sessions come from a test resolver; storage is in memory.
 */

let db: Awaited<ReturnType<typeof startTestDb>>;
let store: MemoryStore;
/** The store's today (settings default timezone, Asia/Kolkata). */
let today: IsoDay;

const steppedUp = (u: UserActor): UserActor => ({ ...u, stepUpAt: Date.now() });
const firstLoginAdmin: UserActor = { ...admin, mustChangePassword: true };

before(async () => {
  db = await startTestDb();
  useTestSessions();
});
after(async () => {
  setObjectStore(null);
  await db.stop();
});
beforeEach(async () => {
  await db.reset();
  invalidateStoreSettings();
  store = memoryStore();
  setObjectStore(store);
  today = toStoreDay(new Date(), 'Asia/Kolkata');
});

type Handler = (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;

function call(handler: Handler, path: string, opts: { method?: string; user?: UserActor; body?: unknown; params?: Record<string, string>; headers?: Record<string, string> } = {}) {
  const req = request(path, { method: opts.method ?? 'GET', user: opts.user, body: opts.body, headers: opts.headers });
  return handler(req, { params: Promise.resolve(opts.params ?? {}) }).then(read);
}

async function makeCategory(name = 'Lehengas') {
  return String((await Category.create({ name }))._id);
}

let skuSeq = 0;
async function makeProduct(over: Record<string, unknown> = {}) {
  skuSeq += 1;
  const category = (over.category as string | undefined) ?? (await makeCategory(`Cat ${skuSeq}`));
  const stockQty = (over.stockQty as number | undefined) ?? 1;
  const p = await Product.create({
    name: `Product ${String(skuSeq).padStart(3, '0')}`,
    sku: `SKU-${skuSeq}`,
    barcode: `BC-${skuSeq}`,
    category,
    tracking: stockQty > 1 ? 'quantity' : 'unique',
    stockQty,
    usableQty: stockQty,
    sellable: true,
    rentable: true,
    salePrice: 50_000,
    rentalPrice: 10_000,
    rentalPriceUnit: 'per_rental',
    costPrice: 20_000,
    bufferDays: 2,
    status: 'active',
    ...over,
  });
  return String(p._id);
}

let bookingSeq = 0;
async function makeBooking(productId: string, start: IsoDay, end: IsoDay, over: { status?: string; qty?: number; bufferDays?: number } = {}) {
  bookingSeq += 1;
  const customer = await Customer.create({ name: `Customer ${bookingSeq}` });
  const b = await Booking.create({
    bookingNumber: `BK-T${bookingSeq}`,
    orderId: new mongoose.Types.ObjectId(),
    customerId: customer._id,
    status: over.status ?? 'reserved',
    createdBy: new mongoose.Types.ObjectId(admin.id),
    lines: [
      {
        productId,
        nameSnapshot: 'Item',
        qty: over.qty ?? 1,
        unitPrice: 10_000,
        depositAmount: 0,
        bufferDays: over.bufferDays ?? 2,
        priceUnit: 'per_rental',
        startDate: dayToDate(start),
        endDate: dayToDate(end),
        blockedFrom: dayToDate(start),
        blockedUntil: dayToDate(end),
      },
    ],
  });
  return String(b._id);
}

async function productDoc(id: string) {
  return (await Product.findById(id).lean())!;
}

async function jpegWithExif(width = 64, height = 48) {
  return sharp({ create: { width, height, channels: 3, background: '#7a1f2b' } })
    .jpeg()
    .withExif({ IFD0: { Copyright: 'Bride Name, Home Address', Artist: 'Phone 98765 43210' } })
    .toBuffer();
}

async function presignAndUpload(user: UserActor, kind: 'product_image' | 'booking_photo', body: Buffer, contentType = 'image/jpeg') {
  const r = await call(presignPost, '/api/uploads/presign', { method: 'POST', user, body: { kind, contentType, size: body.length } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  store.upload('private', r.body.fields.key, body, contentType);
  return r.body.uploadId as string;
}

function validProductBody(category: string, over: Record<string, unknown> = {}) {
  return {
    name: 'Ivory Chikankari Lehenga',
    sku: 'leh-ivory-m',
    barcode: 'leh-ivory-m',
    category,
    tracking: 'unique',
    stockQty: 1,
    sellable: true,
    rentable: true,
    salePrice: 125_000,
    rentalPrice: 18_000,
    rentalPriceUnit: 'per_rental',
    depositAmount: 10_000,
    images: [],
    showOnKiosk: true,
    ...over,
  };
}

/* ---------- permission matrix ---------- */

describe('permission matrix: every B3 endpoint', () => {
  test('401 signed out, 403 for the wrong role or a first sign-in before its password change, success for the right role', async () => {
    const pid = await makeProduct();
    const cid = await makeCategory('Veils');
    const id = { id: pid };
    const range = `from=${today}&to=${addDays(today, 30)}`;
    const check = { lines: [{ type: 'rental', productId: pid, qty: 1, startDate: addDays(today, 3), endDate: addDays(today, 5) }] };
    type Row = { name: string; h: Handler; path: string; method?: string; params?: Record<string, string>; body?: unknown; staffOk: boolean };
    const rows: Row[] = [
      { name: 'GET categories', h: categoriesGet, path: '/api/categories', staffOk: true },
      { name: 'POST categories', h: categoriesPost, path: '/api/categories', method: 'POST', body: { name: 'Jewellery' }, staffOk: false },
      { name: 'PATCH category', h: categoryPatch, path: `/api/categories/${cid}`, method: 'PATCH', params: { id: cid }, body: { name: 'Veils & trains' }, staffOk: false },
      { name: 'GET products', h: productsGet, path: '/api/products', staffOk: true },
      { name: 'POST products', h: productsPost, path: '/api/products', method: 'POST', body: validProductBody(cid), staffOk: false },
      { name: 'GET product', h: productGet, path: `/api/products/${pid}`, params: id, staffOk: true },
      { name: 'PATCH product (price)', h: productPatch, path: `/api/products/${pid}`, method: 'PATCH', params: id, body: { version: 1, salePrice: 55_000 }, staffOk: false },
      { name: 'POST bulk', h: bulkPost, path: '/api/products/bulk', method: 'POST', body: { ids: [pid], action: 'set_category', category: cid }, staffOk: false },
      { name: 'GET by-barcode', h: barcodeGet, path: '/api/products/by-barcode/BC-1', params: { code: (await productDoc(pid)).barcode }, staffOk: true },
      { name: 'GET facets', h: facetsGet, path: '/api/products/facets', staffOk: true },
      { name: 'GET labels', h: labelsGet, path: `/api/products/labels?ids=${pid}`, staffOk: true },
      { name: 'GET availability', h: productAvailabilityGet, path: `/api/products/${pid}/availability?${range}`, params: id, staffOk: true },
      { name: 'POST availability/check', h: availabilityCheck, path: '/api/availability/check', method: 'POST', body: check, staffOk: true },
      { name: 'POST presign (product image)', h: presignPost, path: '/api/uploads/presign', method: 'POST', body: { kind: 'product_image', contentType: 'image/jpeg', size: 1000 }, staffOk: false },
      { name: 'POST presign (booking photo)', h: presignPost, path: '/api/uploads/presign', method: 'POST', body: { kind: 'booking_photo', contentType: 'image/jpeg', size: 1000 }, staffOk: true },
    ];
    for (const r of rows) {
      const opts = { method: r.method, params: r.params, body: r.body };
      assert.equal((await call(r.h, r.path, opts)).status, 401, `${r.name}: signed out`);
      assert.equal((await call(r.h, r.path, { ...opts, user: firstLoginAdmin })).body.error.code, 'PASSWORD_CHANGE_REQUIRED', `${r.name}: first sign-in before the password change`);
      const s = await call(r.h, r.path, { ...opts, user: staff });
      if (r.staffOk) assert.ok(s.status < 300, `${r.name}: staff ${s.status} ${JSON.stringify(s.body)}`);
      else assert.equal(s.status, 403, `${r.name}: staff ${s.status}`);
      // Admin last: some calls change state (the PATCH bumps the version, so it runs once).
      const a = await call(r.h, r.path, { ...opts, user: admin });
      assert.ok(a.status < 300, `${r.name}: admin ${a.status} ${JSON.stringify(a.body)}`);
    }
    // Admin-only writes refused to Staff are audited.
    assert.ok((await AuditLog.countDocuments({ action: 'access.denied', actorId: staff.id })) >= 5);
  });

  test('DELETE needs products:delete (Admin) and a recent step-up', async () => {
    const pid = await makeProduct();
    const path = `/api/products/${pid}`;
    assert.equal((await call(productDelete, path, { method: 'DELETE', params: { id: pid } })).status, 401);
    assert.equal((await call(productDelete, path, { method: 'DELETE', user: steppedUp(staff), params: { id: pid } })).status, 403);
    assert.equal((await call(productDelete, path, { method: 'DELETE', user: admin, params: { id: pid } })).body.error.code, 'STEP_UP_REQUIRED');
    const r = await call(productDelete, path, { method: 'DELETE', user: steppedUp(admin), params: { id: pid } });
    assert.equal(r.status, 200);
    assert.equal(r.body.product.status, 'archived');
  });

  test('complete follows the upload kind: Staff can finish a booking photo, never a product image', async () => {
    const uploadId = await presignAndUpload(admin, 'product_image', await jpegWithExif());
    // An upload is its creator's alone; anyone else reads it as unknown.
    const other = await call(completePost, `/api/uploads/${uploadId}/complete`, { method: 'POST', user: staff, params: { uploadId } });
    assert.equal(other.status, 400);
    assert.equal(other.body.error.details.reason, 'unknown');
    const staffPhoto = await presignAndUpload(staff, 'booking_photo', await jpegWithExif());
    assert.equal((await call(completePost, '/', { method: 'POST', user: staff, params: { uploadId: staffPhoto } })).status, 200);
  });
});

/* ---------- Staff out of service ---------- */

describe('Staff may only set a product out of service', () => {
  test('status + reason + version passes; anything else needs products:write', async () => {
    const pid = await makeProduct();
    const path = `/api/products/${pid}`;
    const priced = await call(productPatch, path, { method: 'PATCH', user: staff, params: { id: pid }, body: { version: 1, status: 'out_of_service', reason: 'Torn hem', salePrice: 1 } });
    assert.equal(priced.status, 403);
    const archive = await call(productPatch, path, { method: 'PATCH', user: staff, params: { id: pid }, body: { version: 1, status: 'archived' } });
    assert.equal(archive.status, 403);
    const noReason = await call(productPatch, path, { method: 'PATCH', user: staff, params: { id: pid }, body: { version: 1, status: 'out_of_service' } });
    assert.equal(noReason.body.error.code, 'VALIDATION_FAILED');
    const ok = await call(productPatch, path, { method: 'PATCH', user: staff, params: { id: pid }, body: { version: 1, status: 'out_of_service', reason: 'Torn hem' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.product.status, 'out_of_service');
    assert.equal(ok.body.product.usableQty, 0);
    const row = await AuditLog.findOne({ action: 'product.out_of_service' }).lean();
    assert.equal(row?.reason, 'Torn hem');
    assert.equal(row?.actorId?.toString(), staff.id);
  });

  test('cost price reaches Admin only', async () => {
    const pid = await makeProduct();
    assert.equal((await call(productGet, '/', { user: staff, params: { id: pid } })).body.product.costPrice, undefined);
    assert.equal((await call(productGet, '/', { user: admin, params: { id: pid } })).body.product.costPrice, 20_000);
    const list = await call(productsGet, '/api/products', { user: staff });
    assert.ok(list.body.items.every((p: { costPrice?: number }) => p.costPrice === undefined));
  });
});

/* ---------- optimistic concurrency ---------- */

describe('stale edits answer 409', () => {
  test('a PATCH with an old version gets STALE_VERSION { current }; GET carries the version as an ETag', async () => {
    const pid = await makeProduct();
    const path = `/api/products/${pid}`;
    const got = await call(productGet, path, { user: admin, params: { id: pid } });
    assert.equal(got.headers.get('etag'), '"1"');
    const first = await call(productPatch, path, { method: 'PATCH', user: admin, params: { id: pid }, body: { version: 1, name: 'Renamed' }, headers: { 'if-match': '"1"' } });
    assert.equal(first.status, 200);
    assert.equal(first.body.product.version, 2);
    assert.equal(first.headers.get('etag'), '"2"');
    const stale = await call(productPatch, path, { method: 'PATCH', user: admin, params: { id: pid }, body: { version: 1, name: 'Mine' }, headers: { 'if-match': '"1"' } });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error.code, 'STALE_VERSION');
    assert.deepEqual(stale.body.error.details, { current: 2 });
    assert.equal((await productDoc(pid)).name, 'Renamed');
  });

  test('If-Match must agree with the body version', async () => {
    const pid = await makeProduct();
    const r = await call(productPatch, '/', { method: 'PATCH', user: admin, params: { id: pid }, body: { version: 1, name: 'X' }, headers: { 'if-match': 'W/"5"' } });
    assert.equal(r.status, 400);
    assert.equal((await productDoc(pid)).version, 1);
  });

  test('two edits of the same version at once: exactly one wins', async () => {
    const pid = await makeProduct();
    const edit = (name: string) => call(productPatch, '/', { method: 'PATCH', user: admin, params: { id: pid }, body: { version: 1, name } });
    const results = await Promise.all([edit('A'), edit('B'), edit('C')]);
    assert.equal(results.filter((r) => r.status === 200).length, 1, JSON.stringify(results.map((r) => r.body)));
    assert.ok(results.filter((r) => r.status !== 200).every((r) => r.body.error.code === 'STALE_VERSION'));
    assert.equal((await productDoc(pid)).version, 2);
  });
});

/* ---------- money, fields, audit ---------- */

describe('validated fields only, money in integer minor units, audited changes', () => {
  test('prices as floats, strings or negatives are refused', async () => {
    const cid = await makeCategory();
    for (const salePrice of [1999.5, '1999', -100, 1e300]) {
      const r = await call(productsPost, '/api/products', { method: 'POST', user: admin, body: validProductBody(cid, { salePrice }) });
      assert.equal(r.status, 400, `salePrice ${salePrice}`);
      assert.equal(r.body.error.code, 'VALIDATION_FAILED');
    }
    const pid = await makeProduct();
    const r = await call(productPatch, '/', { method: 'PATCH', user: admin, params: { id: pid }, body: { version: 1, depositAmount: 10.25 } });
    assert.equal(r.status, 400);
    assert.equal(await Product.countDocuments(), 1);
  });

  test('server-owned fields in a body are ignored', async () => {
    const pid = await makeProduct({ stockQty: 2, tracking: 'quantity' });
    const r = await call(productPatch, '/', { method: 'PATCH', user: admin, params: { id: pid }, body: { version: 1, name: 'Y', usableQty: 999, availabilityRev: -5, _id: '000000000000000000000000', $set: { stockQty: 1 } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = await productDoc(pid);
    assert.equal(p.usableQty, 2);
    assert.equal(p.stockQty, 2);
    assert.equal(p.availabilityRev, 0);
  });

  test('price, deposit, stock and buffer changes are audited with before and after; availability changes bump the checkout lock', async () => {
    const pid = await makeProduct({ stockQty: 2, tracking: 'quantity', depositAmount: 5_000 });
    const r = await call(productPatch, '/', { method: 'PATCH', user: admin, params: { id: pid }, body: { version: 1, salePrice: 60_000, depositAmount: null, stockQty: 3, bufferDays: 4, colour: 'Ivory' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.product.depositAmount, undefined);
    const rows = await AuditLog.find({ entityId: pid }).lean();
    const by = (a: string) => rows.find((x) => x.action === a);
    assert.deepEqual(by('product.price')?.before, { salePrice: 50_000 });
    assert.deepEqual(by('product.price')?.after, { salePrice: 60_000 });
    assert.deepEqual(by('product.deposit')?.before, { depositAmount: 5_000 });
    assert.deepEqual(by('product.deposit')?.after, { depositAmount: null });
    assert.deepEqual([by('product.stock')?.before, by('product.stock')?.after], [{ stockQty: 2 }, { stockQty: 3 }]);
    assert.deepEqual([by('product.buffer')?.before, by('product.buffer')?.after], [{ bufferDays: 2 }, { bufferDays: 4 }]);
    assert.deepEqual(by('product.update')?.meta, { fields: ['colour'] });
    const p = await productDoc(pid);
    assert.equal(p.usableQty, 3);
    assert.equal(p.availabilityRev, 1);
  });

  test('a PATCH that breaks the product’s own rules is refused with the form’s wording', async () => {
    const pid = await makeProduct();
    const r = await call(productPatch, '/', { method: 'PATCH', user: admin, params: { id: pid }, body: { version: 1, rentalPrice: null } });
    assert.equal(r.status, 400);
    assert.equal(r.body.error.message, 'Enter the rental price.');
    const both = await call(productPatch, '/', { method: 'PATCH', user: admin, params: { id: pid }, body: { version: 1, sellable: false, rentable: false } });
    assert.equal(both.body.error.message, 'Choose rent, sale or both.');
  });

  test('create: SKU and barcode upper-cased and unique; audited', async () => {
    const cid = await makeCategory();
    const created = await call(productsPost, '/api/products', { method: 'POST', user: admin, body: validProductBody(cid) });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    assert.equal(created.body.product.sku, 'LEH-IVORY-M');
    assert.equal(created.body.product.usableQty, 1);
    const dupSku = await call(productsPost, '/api/products', { method: 'POST', user: admin, body: validProductBody(cid, { barcode: 'OTHER-1' }) });
    assert.equal(dupSku.body.error.code, 'DUPLICATE_SKU');
    assert.equal(dupSku.body.error.details.productId, created.body.product.id);
    const dupBarcode = await call(productsPost, '/api/products', { method: 'POST', user: admin, body: validProductBody(cid, { sku: 'OTHER-2' }) });
    assert.equal(dupBarcode.body.error.code, 'DUPLICATE_BARCODE');
    const gone = await call(productsPost, '/api/products', { method: 'POST', user: admin, body: validProductBody(new mongoose.Types.ObjectId().toHexString(), { sku: 'X-3', barcode: 'X-3' }) });
    assert.equal(gone.body.error.code, 'VALIDATION_FAILED');
    const row = await AuditLog.findOne({ action: 'product.create' }).lean();
    assert.equal((row?.after as { salePrice?: number }).salePrice, 125_000);
  });
});

/* ---------- bookings protect stock ---------- */

describe('bookings protect stock', () => {
  test('stock can’t drop below the units booked on a future day', async () => {
    const pid = await makeProduct({ stockQty: 3, tracking: 'quantity' });
    await makeBooking(pid, addDays(today, 5), addDays(today, 8), { qty: 2 });
    const r = await call(productPatch, '/', { method: 'PATCH', user: admin, params: { id: pid }, body: { version: 1, stockQty: 1 } });
    assert.equal(r.body.error.code, 'STOCK_BELOW_BOOKED');
    assert.equal(r.body.error.details.maxBooked, 2);
    assert.equal((await call(productPatch, '/', { method: 'PATCH', user: admin, params: { id: pid }, body: { version: 1, stockQty: 2 } })).status, 200);
  });

  test('archiving with upcoming bookings needs confirmFutureBookings (PATCH, bulk, DELETE)', async () => {
    const pid = await makeProduct();
    await makeBooking(pid, addDays(today, 5), addDays(today, 8));
    const patch = await call(productPatch, '/', { method: 'PATCH', user: admin, params: { id: pid }, body: { version: 1, status: 'archived' } });
    assert.equal(patch.body.error.code, 'PRODUCTS_HAVE_BOOKINGS');
    assert.equal(patch.body.error.details.products[0].bookingCount, 1);
    const bulk = await call(bulkPost, '/', { method: 'POST', user: admin, body: { ids: [pid], action: 'deactivate' } });
    assert.equal(bulk.body.error.code, 'PRODUCTS_HAVE_BOOKINGS');
    const del = await call(productDelete, '/', { method: 'DELETE', user: steppedUp(admin), params: { id: pid } });
    assert.equal(del.body.error.code, 'PRODUCTS_HAVE_BOOKINGS');
    const ok = await call(bulkPost, '/', { method: 'POST', user: admin, body: { ids: [pid], action: 'deactivate', confirmFutureBookings: true } });
    assert.deepEqual(ok.body, { updated: 1, skipped: [] });
    assert.equal((await productDoc(pid)).usableQty, 0);
    assert.ok(await AuditLog.exists({ action: 'product.archive', entityId: pid }));
  });

  test('a hard delete is refused once anything names the product, and removes its photos otherwise', async () => {
    const used = await makeProduct();
    await Order.create({
      kind: 'sale',
      number: 'TBV-1',
      saleLines: [{ productId: used, nameSnapshot: 'x', qty: 1, unitPrice: 1, discount: 0, tax: 0 }],
      totals: { subtotal: 1, discount: 0, tax: 0, total: 1, depositDue: 0, taxMode: TAX_MODES[0] },
      status: 'paid',
      idempotencyKey: 'k1',
      createdBy: admin.id,
    });
    const refused = await call(productDelete, '/?hard=true', { method: 'DELETE', user: steppedUp(admin), params: { id: used } });
    assert.equal(refused.body.error.code, 'PRODUCT_IN_USE');
    assert.equal(refused.body.error.details.orderCount, 1);

    const key = 'products/0123456789abcdef0123456789abcdef.webp';
    await store.put('public', key, Buffer.from('x'), 'image/webp');
    const free = await makeProduct({ images: [{ key, url: store.publicUrl(key), alt: 'Front' }] });
    const r = await call(productDelete, '/?hard=true', { method: 'DELETE', user: steppedUp(admin), params: { id: free } });
    assert.equal(r.status, 204);
    assert.equal(await Product.exists({ _id: free }), null);
    assert.equal(await store.head('public', key), null);
    assert.ok(await AuditLog.exists({ action: 'product.delete', entityId: free }));
  });
});

/* ---------- uploads ---------- */

describe('uploads: presign, then the server checks the bytes', () => {
  test('presign refuses oversized and non-image files, and pins type and size in the policy', async () => {
    const big = await call(presignPost, '/', { method: 'POST', user: admin, body: { kind: 'product_image', contentType: 'image/jpeg', size: 5 * 1024 * 1024 + 1 } });
    assert.equal(big.status, 400);
    assert.deepEqual(big.body.error.details.issues[0].path, ['size']);
    for (const contentType of ['image/gif', 'application/pdf', 'image/svg+xml', 'text/html']) {
      const r = await call(presignPost, '/', { method: 'POST', user: admin, body: { kind: 'product_image', contentType, size: 1000 } });
      assert.equal(r.status, 400, contentType);
    }
    const ok = await call(presignPost, '/', { method: 'POST', user: admin, body: { kind: 'product_image', contentType: 'image/png', size: 1000 } });
    assert.match(ok.body.uploadId, /^[a-f0-9]{32}$/);
    assert.equal(ok.body.fields.key, `tmp/${ok.body.uploadId}`);
    assert.equal(ok.body.fields['Content-Type'], 'image/png');
    assert.equal(ok.body.fields['x-max-bytes'], String(5 * 1024 * 1024));
    assert.equal(ok.body.fields['x-expires-sec'], '300');
    assert.equal((await Upload.findById(ok.body.uploadId).lean())?.status, 'pending');
  });

  test('a non-image, a mismatched type or an oversized object is refused, and the raw upload deleted', async () => {
    const cases: { body: Buffer; type: string; reason: string }[] = [
      { body: Buffer.from('<html><script>alert(1)</script></html>'), type: 'image/jpeg', reason: 'type' },
      { body: await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).png().toBuffer(), type: 'image/jpeg', reason: 'type' },
      { body: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]), type: 'image/jpeg', reason: 'decode' },
      { body: Buffer.concat([await jpegWithExif(), Buffer.alloc(5 * 1024 * 1024)]), type: 'image/jpeg', reason: 'size' },
    ];
    for (const c of cases) {
      const r0 = await call(presignPost, '/', { method: 'POST', user: admin, body: { kind: 'product_image', contentType: c.type, size: 1000 } });
      const uploadId = r0.body.uploadId as string;
      store.upload('private', `tmp/${uploadId}`, c.body, c.type);
      const r = await call(completePost, '/', { method: 'POST', user: admin, params: { uploadId } });
      assert.equal(r.status, 400, c.reason);
      assert.equal(r.body.error.code, 'UPLOAD_INVALID');
      assert.equal(r.body.error.details.reason, c.reason);
      assert.equal(await store.head('private', `tmp/${uploadId}`), null, 'raw upload deleted');
    }
    assert.equal([...store.objects.keys()].filter((k) => k.startsWith('public:')).length, 0);
  });

  test('a completed photo is WebP with no EXIF, at most 2400 px, single use, and only its own key is kept', async () => {
    const input = await jpegWithExif(3000, 1000);
    assert.ok((await sharp(input).metadata()).exif, 'the test image carries EXIF');
    const uploadId = await presignAndUpload(admin, 'product_image', input);
    const r = await call(completePost, '/', { method: 'POST', user: admin, params: { uploadId } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.image.url, /^https:\/\/cdn\.test\/products\/[a-f0-9]{32}\.webp$/);
    assert.match(r.body.image.placeholder, /^data:image\/webp;base64,/);
    const key = r.body.image.url.replace('https://cdn.test/', '');
    const stored = store.objects.get(`public:${key}`)!;
    assert.equal(stored.contentType, 'image/webp');
    const meta = await sharp(stored.body).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.exif, undefined);
    assert.equal(meta.xmp, undefined);
    assert.equal(meta.icc, undefined);
    assert.ok(!stored.body.toString('latin1').includes('Bride Name'));
    assert.equal(meta.width, 2400);
    assert.equal(meta.height, 800);
    assert.equal(await store.head('private', `tmp/${uploadId}`), null);

    const again = await call(completePost, '/', { method: 'POST', user: admin, params: { uploadId } });
    assert.equal(again.body.error.details.reason, 'used');
  });

  test('a booking photo stays private: a key plus a short-lived link', async () => {
    const uploadId = await presignAndUpload(staff, 'booking_photo', await jpegWithExif());
    const r = await call(completePost, '/', { method: 'POST', user: staff, params: { uploadId } });
    assert.match(r.body.image.key, /^booking-photos\/[a-f0-9]{32}\.webp$/);
    assert.match(r.body.image.url, /^https:\/\/private\.bucket\.test\//);
    assert.ok(store.objects.has(`private:${r.body.image.key}`));
    assert.equal([...store.objects.keys()].filter((k) => k.startsWith('public:')).length, 0);
  });

  test('products take only photos this server stored', async () => {
    const cid = await makeCategory();
    const uploadId = await presignAndUpload(admin, 'product_image', await jpegWithExif());
    const { body } = await call(completePost, '/', { method: 'POST', user: admin, params: { uploadId } });
    for (const url of ['https://evil.test/products/0123456789abcdef0123456789abcdef.webp', 'blob:http://localhost:3000/abc', 'https://cdn.test/products/ffffffffffffffffffffffffffffffff.webp', 'https://cdn.test/tmp/x']) {
      const r = await call(productsPost, '/', { method: 'POST', user: admin, body: validProductBody(cid, { images: [{ url, alt: 'Front' }] }) });
      assert.equal(r.body.error?.code, 'UPLOAD_INVALID', url);
    }
    const ok = await call(productsPost, '/', { method: 'POST', user: admin, body: validProductBody(cid, { images: [{ url: body.image.url, alt: 'Front view' }] }) });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual(ok.body.product.images, [{ url: body.image.url, alt: 'Front view' }]);
    const doc = await productDoc(ok.body.product.id);
    assert.equal(doc.images[0]!.key, body.image.url.replace('https://cdn.test/', ''));
    assert.equal(doc.images[0]!.placeholder, body.image.placeholder);
    assert.equal(doc.images[0]!.isPrimary, true);
    // Existing photos (the seed's own paths too) are kept on later edits.
    await Product.updateOne({ _id: ok.body.product.id }, { $push: { images: { url: '/seed/products/ruby-front.svg', alt: 'Seed photo' } } });
    const keep = await call(productPatch, '/', { method: 'PATCH', user: admin, params: { id: ok.body.product.id }, body: { version: 1, images: [{ url: '/seed/products/ruby-front.svg', alt: 'Seed' }, { url: body.image.url, alt: 'Front' }] } });
    assert.equal(keep.status, 200, JSON.stringify(keep.body));
    assert.equal(keep.body.product.images[0].url, '/seed/products/ruby-front.svg');
  });
});

/* ---------- availability ---------- */

describe('availability endpoints', () => {
  test('POST /api/availability/check matches getAvailability() for single-unit items', async () => {
    const pid = await makeProduct({ bufferDays: 2 });
    // A reservation, a returned line still cleaning, and an overdue rental still out.
    await makeBooking(pid, addDays(today, 10), addDays(today, 14));
    await makeBooking(pid, addDays(today, 30), addDays(today, 31), { status: 'returned' });
    const overdue = await makeProduct({ bufferDays: 1 });
    await makeBooking(overdue, addDays(today, -6), addDays(today, -2), { status: 'picked_up', bufferDays: 1 });

    const ranges: [number, number][] = [
      [0, 1], [3, 7], [5, 7], [6, 8], [8, 9], [10, 10], [14, 16], [16, 17], [17, 20], [27, 28], [28, 29], [33, 34], [34, 40],
    ];
    for (const product of [pid, overdue]) {
      for (const [s, e] of ranges) {
        const startDate = addDays(today, s);
        const endDate = addDays(today, e);
        const expected = await getAvailability(product, startDate, endDate, { today });
        const r = await call(availabilityCheck, '/', { method: 'POST', user: staff, body: { lines: [{ type: 'rental', productId: product, qty: 1, startDate, endDate }] } });
        assert.equal(r.status, 200);
        const line = r.body.lines[0];
        assert.equal(line.availableQty, expected.available, `${product === pid ? 'reserved' : 'overdue'} ${s}..${e}`);
        assert.equal(line.status === 'unavailable', expected.available < 1, `${s}..${e} status`);
      }
    }
  });

  test('matches for multi-unit stock too when the bookings don’t overlap each other', async () => {
    const pid = await makeProduct({ stockQty: 3, tracking: 'quantity', bufferDays: 1 });
    await makeBooking(pid, addDays(today, 2), addDays(today, 4), { qty: 2, bufferDays: 1 });
    await makeBooking(pid, addDays(today, 9), addDays(today, 9), { qty: 3, bufferDays: 1 });
    for (const [s, e] of [[0, 0], [0, 2], [3, 5], [6, 7], [7, 8], [10, 11], [11, 12]] as [number, number][]) {
      const startDate = addDays(today, s);
      const endDate = addDays(today, e);
      const expected = await getAvailability(pid, startDate, endDate, { today });
      const r = await call(availabilityCheck, '/', { method: 'POST', user: staff, body: { lines: [{ type: 'rental', productId: pid, qty: 1, startDate, endDate }] } });
      assert.equal(r.body.lines[0].availableQty, expected.available, `${s}..${e}`);
    }
  });

  test('an unavailable line names the conflicting booking and the next free start', async () => {
    const pid = await makeProduct({ bufferDays: 2 });
    const bid = await makeBooking(pid, addDays(today, 10), addDays(today, 14));
    const r = await call(availabilityCheck, '/', { method: 'POST', user: staff, body: { lines: [{ type: 'rental', productId: pid, qty: 1, startDate: addDays(today, 12), endDate: addDays(today, 13) }] } });
    const line = r.body.lines[0];
    assert.equal(r.body.ok, false);
    assert.equal(line.status, 'unavailable');
    assert.equal(line.conflicts[0].bookingId, bid);
    assert.equal(line.conflicts[0].blockedUntil, addDays(today, 16));
    // 2-day rental + 2 buffer days needs 4 free days; the booking blocks through today+16.
    assert.equal(line.nextAvailableStart, addDays(today, 17));
    assert.equal(r.body.today, today);
  });

  test('GET /api/products/[id]/availability returns booked and cleaning windows with booking ids', async () => {
    const pid = await makeProduct({ bufferDays: 2 });
    const bid = await makeBooking(pid, addDays(today, 3), addDays(today, 5));
    await makeBooking(pid, addDays(today, 60), addDays(today, 61), { status: 'cancelled' });
    const from = today;
    const to = addDays(today, 30);
    const r = await productAvailabilityGet(request(`/api/products/${pid}/availability?from=${from}&to=${to}`, { user: staff }), { params: Promise.resolve({ id: pid }) }).then(read);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.windows.length, 1);
    const w = r.body.windows[0];
    assert.deepEqual(
      { bookingId: w.bookingId, startDate: w.startDate, endDate: w.endDate, blockedUntil: w.blockedUntil, bufferDays: w.bufferDays, status: w.status },
      { bookingId: bid, startDate: addDays(today, 3), endDate: addDays(today, 5), blockedUntil: addDays(today, 7), bufferDays: 2, status: 'reserved' }
    );
    assert.equal(r.body.freeByDay[addDays(today, 2)], 1);
    assert.equal(r.body.freeByDay[addDays(today, 7)], 0);
    assert.equal(r.body.freeByDay[addDays(today, 8)], 1);
    const tooLong = await productAvailabilityGet(request(`/api/products/${pid}/availability?from=${from}&to=${addDays(today, 401)}`, { user: staff }), { params: Promise.resolve({ id: pid }) }).then(read);
    assert.equal(tooLong.status, 400);
  });

  test('the product list’s free-dates filter keeps only products free for the whole blocked window', async () => {
    const booked = await makeProduct({ bufferDays: 2 });
    const free = await makeProduct({ bufferDays: 2 });
    await makeProduct({ rentable: false, rentalPrice: undefined });
    await makeBooking(booked, addDays(today, 10), addDays(today, 12));
    // 6..8 blocks 6..10 with the buffer: it reaches the booking's first day.
    const req = request(`/api/products?availableFrom=${addDays(today, 6)}&availableTo=${addDays(today, 8)}`, { user: staff });
    const r = await productsGet(req).then(read);
    assert.deepEqual(
      r.body.items.map((p: { id: string }) => p.id),
      [free]
    );
    const earlier = await productsGet(request(`/api/products?availableFrom=${addDays(today, 5)}&availableTo=${addDays(today, 7)}`, { user: staff })).then(read);
    assert.equal(earlier.body.total, 2);
  });
});

/* ---------- reads ---------- */

describe('reads', () => {
  test('barcode lookups are case-insensitive; a miss names the code', async () => {
    const pid = await makeProduct({ barcode: 'TBV-RUBY-01' });
    const hit = await call(barcodeGet, '/', { user: staff, params: { code: ' tbv-ruby-01 ' } });
    assert.equal(hit.body.product.id, pid);
    const miss = await call(barcodeGet, '/', { user: staff, params: { code: 'NOPE-1234' } });
    assert.equal(miss.status, 404);
    assert.deepEqual(miss.body.error, { code: 'UNKNOWN_BARCODE', message: 'No product has the barcode NOPE-1234.', details: { code: 'NOPE-1234' } });
    const junk = await call(barcodeGet, '/', { user: staff, params: { code: '{"$ne":1}' } });
    assert.equal(junk.body.error.code, 'UNKNOWN_BARCODE');
  });

  test('list: search by name, SKU or barcode, filters, sorted by name, page size capped at 100', async () => {
    const cid = await makeCategory('Dupattas');
    await makeProduct({ name: 'Zari Dupatta', category: cid, size: 'Free', colour: 'Gold' });
    await makeProduct({ name: 'Amber Veil', sku: 'VEIL-AMBER', barcode: 'VEIL-AMBER', colour: 'gold' });
    await makeProduct({ name: 'Mint Lehenga', sellable: false, salePrice: undefined });
    const get = (qs: string) => productsGet(request(`/api/products${qs}`, { user: staff })).then(read);
    assert.deepEqual((await get('')).body.items.map((p: { name: string }) => p.name), ['Amber Veil', 'Mint Lehenga', 'Zari Dupatta']);
    assert.equal((await get('?q=veil-amb')).body.items[0].name, 'Amber Veil');
    assert.equal((await get('?q=dupatta')).body.total, 1);
    assert.equal((await get('?q=.*')).body.total, 0, 'the search is literal, never a regex');
    assert.equal((await get('?colour=GOLD')).body.total, 2);
    assert.equal((await get(`?category=${cid}`)).body.total, 1);
    assert.equal((await get('?mode=sale')).body.total, 2);
    assert.equal((await get('?pageSize=101')).status, 400);
    assert.equal((await get('?category=nope')).status, 400);
    const page2 = (await get('?pageSize=2&page=2')).body;
    assert.deepEqual([page2.total, page2.items.length, page2.items[0].name], [3, 1, 'Zari Dupatta']);
  });

  test('labels keep the order asked and refuse more than 100 ids; facets list sizes and colours', async () => {
    const a = await makeProduct({ size: 'M', colour: 'Ivory' });
    const b = await makeProduct({ size: '10', colour: 'Red' });
    await makeProduct({ size: '8' });
    const r = await labelsGet(request(`/api/products/labels?ids=${b},${a},${new mongoose.Types.ObjectId()}`, { user: staff })).then(read);
    assert.deepEqual(r.body.items.map((x: { id: string }) => x.id), [b, a]);
    assert.deepEqual(Object.keys(r.body.items[0]).sort(), ['barcode', 'id', 'name', 'rentable', 'rentalPrice', 'rentalPriceUnit', 'salePrice', 'sellable', 'sku']);
    const many = Array.from({ length: 101 }, () => new mongoose.Types.ObjectId().toHexString()).join(',');
    assert.equal((await labelsGet(request(`/api/products/labels?ids=${many}`, { user: staff })).then(read)).status, 400);
    const f = await call(facetsGet, '/', { user: staff });
    assert.deepEqual(f.body, { sizes: ['8', '10', 'M'], colours: ['Ivory', 'Red'] });
  });
});

/* ---------- categories ---------- */

describe('categories', () => {
  test('names are unique ignoring case; a category in use can’t be deleted; changes are audited', async () => {
    const created = await call(categoriesPost, '/', { method: 'POST', user: admin, body: { name: 'Jewellery' } });
    assert.equal(created.status, 200);
    const id = created.body.category.id;
    assert.equal((await call(categoriesPost, '/', { method: 'POST', user: admin, body: { name: 'JEWELLERY' } })).body.error.code, 'DUPLICATE_CATEGORY');
    await makeProduct({ category: id });
    await makeProduct({ category: id, status: 'archived', usableQty: 0 });
    const list = await call(categoriesGet, '/', { user: staff });
    assert.equal(list.body.items.find((c: { id: string }) => c.id === id).productCount, 1, 'archived products aren’t counted');
    const del = await call(categoryDelete, '/', { method: 'DELETE', user: admin, params: { id } });
    assert.equal(del.body.error.code, 'CATEGORY_IN_USE');
    assert.equal(del.body.error.details.productCount, 2);
    const renamed = await call(categoryPatch, '/', { method: 'PATCH', user: admin, params: { id }, body: { name: 'Fine jewellery' } });
    assert.equal(renamed.body.category.productCount, 1);
    const empty = await makeCategory('Empty');
    assert.equal((await call(categoryDelete, '/', { method: 'DELETE', user: admin, params: { id: empty } })).status, 204);
    const actions = (await AuditLog.find({ entity: 'category' }).lean()).map((r) => r.action).sort();
    assert.deepEqual(actions, ['category.create', 'category.delete', 'category.update']);
  });
});
