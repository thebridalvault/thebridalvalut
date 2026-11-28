import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, describe, mock, test } from 'node:test';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { GET as bookingsGet } from '@/app/api/customers/[id]/bookings/route';
import { GET as contactGet } from '@/app/api/customers/[id]/contact/route';
import { GET as duplicatesGet } from '@/app/api/customers/[id]/duplicates/route';
import { DELETE as proofDelete, GET as proofGet } from '@/app/api/customers/[id]/id-proofs/[proofId]/route';
import { POST as proofPresign } from '@/app/api/customers/[id]/id-proofs/presign/route';
import { POST as proofComplete } from '@/app/api/customers/[id]/id-proofs/route';
import { POST as mergePost } from '@/app/api/customers/[id]/merge/route';
import { DELETE as customerDelete, GET as customerGet, PATCH as customerPatch } from '@/app/api/customers/[id]/route';
import { GET as customersGet, POST as customersPost } from '@/app/api/customers/route';
import { POST as customersSearch } from '@/app/api/customers/search/route';
import { POST as uploadsPresign } from '@/app/api/uploads/presign/route';
import { dayToDate, toStoreDay } from '@/lib/dates';
import { AuditLog } from '@/models/AuditLog';
import { Booking } from '@/models/Booking';
import { Customer } from '@/models/Customer';
import { Order } from '@/models/Order';
import { Payment } from '@/models/Payment';
import { Wishlist } from '@/models/Wishlist';
import type { UserActor } from './actor';
import { openField, openProofKey, phoneIndexOf } from './customer-pii';
import { encryptLegacyCustomers, plaintextCustomerCount } from './customer-migration';
import { resetEnvCache } from './env';
import { checkPdf } from './id-proofs';
import { invalidateStoreSettings } from './settings';
import { memoryStore, setObjectStore, type MemoryStore } from './storage';
import { startTestDb } from './test/mongo';
import { admin, read, request, staff, useTestSessions } from './test/requests';

/*
 * B4 definition of done: no plaintext phone, email, address or ID-proof key in the database;
 * phone search through the blind index; an audit row for every contact or ID-proof view (and no
 * values when it can't be written); erasure leaves orders, bookings and payments intact. Plus the
 * permission matrix over every B4 endpoint, masking, duplicate phones under a race, the upload
 * checks, merge and the resumable migration.
 */

let db: Awaited<ReturnType<typeof startTestDb>>;
let store: MemoryStore;

const steppedUp = (u: UserActor): UserActor => ({ ...u, stepUpAt: Date.now() });
const PHONE = '+91 98201 23456';
const EMAIL = 'aditi.rao@example.com';
const ADDRESS = '12 Carter Road, Bandra West, Mumbai';

before(async () => {
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.HASH_PEPPER = 'b4-test-pepper-'.padEnd(40, 'x');
  resetEnvCache();
  db = await startTestDb();
  useTestSessions();
});
after(async () => {
  setObjectStore(null);
  await db.stop();
  delete process.env.DATA_ENCRYPTION_KEY;
  delete process.env.HASH_PEPPER;
  resetEnvCache();
});
beforeEach(async () => {
  await db.reset();
  invalidateStoreSettings();
  store = memoryStore();
  setObjectStore(store);
});

type Handler = (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;

function call(handler: Handler, path: string, opts: { method?: string; user?: UserActor; body?: unknown; params?: Record<string, string> } = {}) {
  const req = request(path, { method: opts.method ?? 'GET', user: opts.user, body: opts.body });
  return handler(req, { params: Promise.resolve(opts.params ?? {}) }).then(read);
}

async function createCustomer(body: Record<string, unknown> = {}, user: UserActor = staff) {
  const r = await call(customersPost, '/api/customers', { method: 'POST', user, body: { name: 'Aditi Rao', phone: PHONE, email: EMAIL, address: ADDRESS, ...body } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.customer.id as string;
}

async function pngWithExif() {
  return sharp({ create: { width: 64, height: 40, channels: 3, background: '#ffffff' } })
    .png()
    .withExif({ IFD0: { Artist: 'Aadhaar 1234 5678 9012', Copyright: 'Home address' } })
    .toBuffer();
}

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n', 'latin1');

/** presign → the browser's POST (the memory store) → finalise. */
async function addIdProof(customerId: string, body: Buffer, contentType: string, user: UserActor = staff, fileName = 'id-front.png') {
  const p = await call(proofPresign, '/', { method: 'POST', user, params: { id: customerId }, body: { contentType, size: body.length } });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  store.upload('private', p.body.fields.key, body, contentType);
  return call(proofComplete, '/', { method: 'POST', user, params: { id: customerId }, body: { uploadId: p.body.uploadId, kind: 'government_id', fileName } });
}

let seq = 0;
/** A rental order + booking + payments for a customer (B5 isn't built: written directly). */
async function makeRental(customerId: string, over: { status?: string; depositRefunded?: boolean; rentPaid?: number } = {}) {
  seq += 1;
  const orderId = new mongoose.Types.ObjectId();
  const bookingId = new mongoose.Types.ObjectId();
  const start = toStoreDay(new Date(Date.now() - 20 * 86_400_000), 'Asia/Kolkata');
  const end = toStoreDay(new Date(Date.now() - 17 * 86_400_000), 'Asia/Kolkata');
  await Order.create({
    _id: orderId,
    kind: 'rental',
    number: `BK-T-${seq}`,
    customerId,
    bookingIds: [bookingId],
    totals: { subtotal: 10_000, discount: 0, tax: 0, total: 10_000, depositDue: 5_000, taxMode: 'none' },
    status: 'paid',
    idempotencyKey: `t:${seq}`,
    createdBy: admin.id,
  });
  await Booking.create({
    _id: bookingId,
    bookingNumber: `BK-T-${seq}`,
    orderId,
    customerId,
    status: over.status ?? 'completed',
    createdBy: admin.id,
    pickup: { at: new Date(), by: admin.id, idChecked: true, idNote: 'Aadhaar ending 9012' },
    lines: [
      {
        productId: new mongoose.Types.ObjectId(),
        nameSnapshot: 'Ruby lehenga',
        qty: 1,
        unitPrice: 10_000,
        depositAmount: 5_000,
        bufferDays: 2,
        priceUnit: 'per_rental',
        startDate: dayToDate(start),
        endDate: dayToDate(end),
        blockedFrom: dayToDate(start),
        blockedUntil: dayToDate(end),
      },
    ],
  });
  const pay = (kind: string, direction: 'in' | 'out', amount: number) => ({ orderId, bookingId, kind, direction, amount, method: 'Cash', takenBy: admin.id, at: new Date() });
  await Payment.create([pay('rental', 'in', over.rentPaid ?? 10_000), pay('deposit', 'in', 5_000), ...(over.depositRefunded === false ? [] : [pay('deposit_refund', 'out', 5_000)])]);
  return { orderId: String(orderId), bookingId: String(bookingId) };
}

/** Everything stored for a customer, as one string: what a database dump would show. */
async function rawDump(id: string) {
  const raw = await Customer.collection.findOne({ _id: new mongoose.Types.ObjectId(id) });
  return { raw: raw!, text: JSON.stringify(raw) };
}

describe('permission matrix over every B4 endpoint', () => {
  test('anonymous → 401; Staff → only the counter routes; Admin → all (with step-up where marked)', async () => {
    const id = await createCustomer();
    const other = await createCustomer({ name: 'Other', phone: '+91 90000 00001', email: '' });
    const proof = await addIdProof(id, await pngWithExif(), 'image/png');
    const proofId = proof.body.idProof.id as string;
    const routes: { name: string; h: Handler; method?: string; params?: Record<string, string>; body?: unknown; staffOk: boolean; stepUp?: boolean }[] = [
      { name: 'GET list', h: customersGet, staffOk: true },
      { name: 'POST create', h: customersPost, method: 'POST', body: { name: 'N', phone: '+91 90000 00002' }, staffOk: true },
      { name: 'GET profile', h: customerGet, params: { id }, staffOk: true },
      { name: 'PATCH', h: customerPatch, method: 'PATCH', params: { id }, body: { notes: 'x' }, staffOk: true },
      { name: 'GET contact', h: contactGet, params: { id }, staffOk: true },
      { name: 'GET duplicates', h: duplicatesGet, params: { id }, staffOk: true },
      { name: 'GET bookings', h: bookingsGet, params: { id }, staffOk: true },
      { name: 'POST presign', h: proofPresign, method: 'POST', params: { id }, body: { contentType: 'image/png', size: 10 }, staffOk: true },
      { name: 'GET id proof', h: proofGet, params: { id, proofId }, staffOk: true },
      { name: 'DELETE id proof', h: proofDelete, method: 'DELETE', params: { id, proofId }, staffOk: false, stepUp: true },
      { name: 'POST merge', h: mergePost, method: 'POST', params: { id: other }, body: { intoId: id }, staffOk: false, stepUp: true },
      { name: 'DELETE customer', h: customerDelete, method: 'DELETE', params: { id: other }, staffOk: false, stepUp: true },
    ];
    for (const r of routes) {
      const anon = await call(r.h, '/', { method: r.method, params: r.params, body: r.body });
      assert.equal(anon.status, 401, `${r.name} anonymous`);
      const s = await call(r.h, '/', { method: r.method, user: staff, params: r.params, body: r.body });
      if (r.staffOk) assert.ok(s.status < 400, `${r.name} staff: ${s.status} ${JSON.stringify(s.body)}`);
      else assert.equal(s.body.error.code, 'FORBIDDEN', `${r.name} staff`);
      if (r.stepUp) {
        const a = await call(r.h, '/', { method: r.method, user: admin, params: r.params, body: r.body });
        assert.equal(a.body.error.code, 'STEP_UP_REQUIRED', `${r.name} admin without step-up`);
      }
    }
    // Staff refusals are audited as access.denied.
    assert.ok((await AuditLog.countDocuments({ action: 'access.denied', actorId: staff.id })) >= 3);
    // Admin finally does the step-up ones (proof delete; the rest are covered below).
    assert.equal((await call(proofDelete, '/', { method: 'DELETE', user: steppedUp(admin), params: { id, proofId } })).status, 204);
  });

  test('an ID-proof link also needs customers:read_pii (both roles hold it today, D-293)', async () => {
    const { can } = await import('./permissions');
    assert.equal(can('staff', 'customers:read_pii'), true);
    assert.equal(can('admin', 'customers:read_pii'), true);
    assert.equal(can('device', 'customers:read_pii'), false);
  });
});

describe('data at rest: no plaintext contact details or ID-proof keys', () => {
  test('create, edit and an uploaded ID proof leave only ciphertext and blind indexes', async () => {
    const id = await createCustomer();
    await call(customerPatch, '/', { method: 'PATCH', user: staff, params: { id }, body: { email: 'aditi.new@example.com', address: '7 Hill Road, Mumbai' } });
    const proof = await addIdProof(id, await pngWithExif(), 'image/png');
    assert.equal(proof.status, 200, JSON.stringify(proof.body));
    assert.equal('url' in proof.body.idProof, false);

    const { raw, text } = await rawDump(id);
    for (const k of ['phone', 'email', 'address', 'phoneKey']) assert.equal(raw[k], undefined, `no ${k} field`);
    for (const plain of ['98201', '23456', '9820123456', 'aditi.rao', 'aditi.new', 'example.com', 'Hill Road', 'Carter Road', 'id-proofs/']) assert.ok(!text.includes(plain), `"${plain}" is not stored`);
    assert.match(raw.phoneEnc, /^v1\./);
    assert.match(raw.emailEnc, /^v1\./);
    assert.match(raw.addressEnc, /^v1\./);
    assert.match(raw.phoneIndex, /^[a-f0-9]{64}$/);
    assert.equal(raw.idProofs[0].storageKey, undefined);
    assert.match(raw.idProofs[0].storageKeyEnc, /^v1\./);
    // The values open only under their own customer and field.
    assert.equal(openField(id, 'phone', raw.phoneEnc), PHONE);
    assert.throws(() => openField(id, 'email', raw.phoneEnc));
    assert.throws(() => openField(String(new mongoose.Types.ObjectId()), 'phone', raw.phoneEnc));
    // Audit rows name fields, never values.
    const audits = JSON.stringify(await AuditLog.find({ entityId: id }).lean());
    for (const plain of ['98201', 'aditi', 'Hill Road', 'id-proofs/']) assert.ok(!audits.includes(plain), `audit has no "${plain}"`);
    const update = await AuditLog.findOne({ action: 'customer.update', entityId: id }).lean();
    assert.deepEqual((update!.meta as { fields: string[] }).fields.sort(), ['address', 'email']);
  });

  test('responses mask phone and email; the full values only come from /contact', async () => {
    const id = await createCustomer();
    const list = await call(customersGet, '/api/customers', { user: staff });
    const row = list.body.items[0];
    assert.equal(row.phone, '•••• 3456');
    assert.equal(row.email, 'a•••@example.com');
    assert.equal(row.contactMasked, true);
    const profile = await call(customerGet, '/', { user: staff, params: { id } });
    assert.equal(profile.body.customer.phone, '•••• 3456');
    assert.ok(!JSON.stringify(profile.body).includes('98201'));
    assert.ok(!JSON.stringify(profile.body).includes('Carter'));
    const contact = await call(contactGet, '/', { user: staff, params: { id } });
    assert.deepEqual(contact.body, { phone: PHONE, email: EMAIL, address: ADDRESS });
  });
});

describe('search through the blind indexes', () => {
  test('a whole phone in any format finds the customer; part of one doesn’t; names and emails work', async () => {
    const id = await createCustomer();
    await createCustomer({ name: 'Sneha Kapoor', phone: '+91 99300 11872', email: 'sneha@example.com' });
    // B8 (D-359): searches go in a POST body, so a number or email never sits in a URL.
    const q = async (text: string) => (await call(customersSearch, '/api/customers/search', { method: 'POST', user: staff, body: { q: text } })).body.items.map((c: { id: string }) => c.id);
    assert.deepEqual(await q('9820123456'), [id]);
    assert.deepEqual(await q('098201 23456'), [id]);
    assert.deepEqual(await q('+91-98201-23456'), [id]);
    assert.deepEqual(await q('98201'), []); // partial: contact details are ciphertext (D-291)
    assert.deepEqual(await q('ADITI.RAO@EXAMPLE.COM'), [id]);
    assert.deepEqual(await q('aditi'), [id]);
    assert.deepEqual(await q('kap'), (await q('sneha@example.com')));
    assert.deepEqual(await q('.*'), []); // the name search is literal
    // The query string takes names only.
    const byName = await call(customersGet, '/api/customers?q=aditi', { user: staff });
    assert.deepEqual(byName.body.items.map((c: { id: string }) => c.id), [id]);
    for (const text of ['9820123456', 'aditi.rao@example.com']) assert.equal((await call(customersGet, `/api/customers?q=${encodeURIComponent(text)}`, { user: staff })).status, 400, text);
  });
});

describe('every contact or ID-proof view is audited', () => {
  test('each call writes a row; the row holds no values', async () => {
    const id = await createCustomer();
    const proof = await addIdProof(id, PDF, 'application/pdf', staff, 'passport.pdf');
    assert.equal(proof.status, 200, JSON.stringify(proof.body));
    const proofId = proof.body.idProof.id as string;
    for (let i = 0; i < 3; i++) assert.equal((await call(contactGet, '/', { user: staff, params: { id } })).status, 200);
    for (let i = 0; i < 2; i++) {
      const link = await call(proofGet, '/', { user: admin, params: { id, proofId } });
      assert.equal(link.status, 200);
      assert.match(link.body.url, /^https:\/\/private\.bucket\.test\/id-proofs\/[a-f0-9]{32}\.pdf\?expires=300$/);
      assert.ok(Date.parse(link.body.expiresAt) - Date.now() <= 5 * 60_000);
    }
    assert.equal(await AuditLog.countDocuments({ action: 'customer.contact.view', entityId: id, actorId: staff.id }), 3);
    assert.equal(await AuditLog.countDocuments({ action: 'customer.id_proof.view', entityId: id, actorId: admin.id }), 2);
    const rows = JSON.stringify(await AuditLog.find({ action: /view$/ }).lean());
    assert.ok(!rows.includes('98201') && !rows.includes('id-proofs/'));
  });

  test('no audit row, no values: a failed write refuses the contact and the link', async () => {
    const id = await createCustomer();
    const proof = await addIdProof(id, PDF, 'application/pdf');
    const failing = mock.method(AuditLog, 'create', async () => {
      throw new Error('audit store down');
    });
    try {
      const contact = await call(contactGet, '/', { user: staff, params: { id } });
      assert.equal(contact.status, 500);
      assert.ok(!JSON.stringify(contact.body).includes('98201'));
      const link = await call(proofGet, '/', { user: staff, params: { id, proofId: proof.body.idProof.id } });
      assert.equal(link.status, 500);
      assert.equal(link.body.url, undefined);
    } finally {
      failing.mock.restore();
    }
  });
});

describe('duplicate phones', () => {
  test('DUPLICATE_PHONE on create and edit, whatever the format; two racing creates can’t both win', async () => {
    const id = await createCustomer();
    const dup = await call(customersPost, '/', { method: 'POST', user: staff, body: { name: 'Again', phone: '098201 23456' } });
    assert.equal(dup.body.error.code, 'DUPLICATE_PHONE');
    assert.deepEqual(dup.body.error.details, { customerId: id, name: 'Aditi Rao', field: 'phone' });
    const other = await createCustomer({ name: 'Other', phone: '+91 90000 00001', email: '' });
    const edit = await call(customerPatch, '/', { method: 'PATCH', user: staff, params: { id: other }, body: { phone: '9820123456' } });
    assert.equal(edit.body.error.code, 'DUPLICATE_PHONE');
    // Re-sending the same number in another format only rewrites how it's written.
    const same = await call(customerPatch, '/', { method: 'PATCH', user: staff, params: { id }, body: { phone: '098201 23456', name: 'Aditi R. Rao' } });
    assert.equal(same.status, 200);

    const race = await Promise.all(Array.from({ length: 4 }, (_, i) => call(customersPost, '/', { method: 'POST', user: staff, body: { name: `Racer ${i}`, phone: '+91 91111 22222' } })));
    assert.equal(race.filter((r) => r.status === 200).length, 1);
    assert.ok(race.filter((r) => r.status !== 200).every((r) => r.body.error.code === 'DUPLICATE_PHONE'));
  });

  test('duplicates match on the blind indexes (phone incl. legacy copies, email)', async () => {
    const id = await createCustomer();
    const sameEmail = await createCustomer({ name: 'Aditi R.', phone: '+91 91670 22841' });
    const r = await call(duplicatesGet, '/', { user: staff, params: { id } });
    assert.deepEqual(r.body.items.map((d: { customer: { id: string }; matchedOn: string[] }) => [d.customer.id, d.matchedOn]), [[sameEmail, ['email']]]);
  });
});

describe('ID proofs: presign, check, finalise, view, remove', () => {
  test('presign takes JPG, PNG and PDF up to 5 MB; WebP and bigger files are refused', async () => {
    const id = await createCustomer();
    for (const contentType of ['image/jpeg', 'image/png', 'application/pdf']) {
      const r = await call(proofPresign, '/', { method: 'POST', user: staff, params: { id }, body: { contentType, size: 1000 } });
      assert.equal(r.status, 200, contentType);
      assert.equal(r.body.fields['x-max-bytes'], String(5 * 1024 * 1024));
      assert.match(r.body.fields.key, /^tmp\/[a-f0-9]{32}$/);
    }
    for (const body of [{ contentType: 'image/webp', size: 1000 }, { contentType: 'image/svg+xml', size: 1000 }, { contentType: 'application/pdf', size: 5 * 1024 * 1024 + 1 }]) {
      assert.equal((await call(proofPresign, '/', { method: 'POST', user: staff, params: { id }, body })).body.error.code, 'VALIDATION_FAILED', JSON.stringify(body));
    }
    // The generic presign agrees (WebP gone for ID proofs).
    assert.equal((await call(uploadsPresign, '/', { method: 'POST', user: staff, body: { kind: 'id_proof', customerId: id, contentType: 'image/webp', size: 10 } })).body.error.code, 'VALIDATION_FAILED');
    assert.equal((await call(proofPresign, '/', { method: 'POST', user: staff, params: { id: String(new mongoose.Types.ObjectId()) }, body: { contentType: 'image/png', size: 10 } })).body.error.code, 'NOT_FOUND');
  });

  test('images are re-encoded without EXIF; the raw upload is gone; single use; creator and customer only', async () => {
    const id = await createCustomer();
    const other = await createCustomer({ name: 'Other', phone: '+91 90000 00001', email: '' });
    const p = await call(proofPresign, '/', { method: 'POST', user: staff, params: { id }, body: { contentType: 'image/png', size: 1000 } });
    store.upload('private', p.body.fields.key, await pngWithExif(), 'image/png');
    const complete = (user: UserActor, customerId: string) => call(proofComplete, '/', { method: 'POST', user, params: { id: customerId }, body: { uploadId: p.body.uploadId, kind: 'passport', fileName: '../../etc/passwd\u0000.png' } });
    assert.equal((await complete(admin, id)).body.error.code, 'UPLOAD_INVALID'); // not the creator
    assert.equal((await complete(staff, other)).body.error.code, 'UPLOAD_INVALID'); // another customer
    const ok = await complete(staff, id);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.idProof.fileName, 'passwd.png');
    assert.equal(ok.body.idProof.contentType, 'image/webp');
    assert.equal((await complete(staff, id)).body.error.code, 'UPLOAD_INVALID'); // used
    assert.equal(store.objects.has(`private:${p.body.fields.key}`), false);

    const raw = (await Customer.collection.findOne({ _id: new mongoose.Types.ObjectId(id) }))!;
    const key = openProofKey(id, String(raw.idProofs[0]._id), raw.idProofs[0].storageKeyEnc);
    const stored = store.objects.get(`private:${key}`)!;
    assert.equal(stored.contentType, 'image/webp');
    const meta = await sharp(stored.body).metadata();
    assert.equal(meta.exif, undefined);
    assert.ok(!stored.body.toString('latin1').includes('Aadhaar'));
  });

  test('PDFs must be PDFs and carry no scripts, launch actions or attachments', async () => {
    const id = await createCustomer();
    assert.equal((await addIdProof(id, PDF, 'application/pdf')).status, 200);
    for (const bad of [
      Buffer.from('<html><script>alert(1)</script></html>'),
      Buffer.from('%PDF-1.7\n<< /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>\n%%EOF'),
      Buffer.from('%PDF-1.7\n<< /S /Launch /F (cmd.exe) >>\n%%EOF'),
      Buffer.from('%PDF-1.7\n<< /Names << /EmbeddedFiles 3 0 R >> >>\n%%EOF'),
      Buffer.from('%PDF-1.7\n<< /S /J#61vaScript >>\n%%EOF'),
    ]) {
      const r = await addIdProof(id, bad, 'application/pdf');
      assert.equal(r.body.error.code, 'UPLOAD_INVALID', bad.toString().slice(0, 40));
    }
    assert.doesNotThrow(() => checkPdf(PDF));
    // A PNG claiming to be a PDF, and a PDF claiming to be a PNG.
    assert.equal((await addIdProof(id, await pngWithExif(), 'application/pdf')).body.error.code, 'UPLOAD_INVALID');
    assert.equal((await addIdProof(id, PDF, 'image/png')).body.error.code, 'UPLOAD_INVALID');
  });

  test('removing a proof deletes the record and the file, audited', async () => {
    const id = await createCustomer();
    const proof = await addIdProof(id, PDF, 'application/pdf');
    const raw = (await Customer.collection.findOne({ _id: new mongoose.Types.ObjectId(id) }))!;
    const key = openProofKey(id, proof.body.idProof.id, raw.idProofs[0].storageKeyEnc);
    assert.ok(store.objects.has(`private:${key}`));
    assert.equal((await call(proofDelete, '/', { method: 'DELETE', user: steppedUp(admin), params: { id, proofId: proof.body.idProof.id } })).status, 204);
    assert.equal(store.objects.has(`private:${key}`), false);
    assert.equal((await call(customerGet, '/', { user: staff, params: { id } })).body.idProofs.length, 0);
    assert.equal(await AuditLog.countDocuments({ action: 'customer.id_proof.remove', entityId: id }), 1);
    assert.equal((await call(proofGet, '/', { user: staff, params: { id, proofId: proof.body.idProof.id } })).body.error.code, 'NOT_FOUND');
  });
});

describe('erasure (DELETE /api/customers/[id])', () => {
  test('anonymises the customer and deletes ID proofs; orders, bookings and payments stay intact', async () => {
    const id = await createCustomer({ notes: 'Prefers fittings after 5 pm', measurements: { bust: 86, waist: 70 } });
    const { orderId, bookingId } = await makeRental(id);
    const proof = await addIdProof(id, PDF, 'application/pdf');
    const raw0 = (await Customer.collection.findOne({ _id: new mongoose.Types.ObjectId(id) }))!;
    const key = openProofKey(id, proof.body.idProof.id, raw0.idProofs[0].storageKeyEnc);
    await Wishlist.collection.insertOne({ code: 'ABCDEF', customerName: 'Aditi Rao', phoneEnc: 'v1.sealed', phoneIndex: phoneIndexOf(PHONE), status: 'open' });
    const before = { orders: await Order.countDocuments({ customerId: id }), bookings: await Booking.countDocuments({ customerId: id }), payments: await Payment.countDocuments({ orderId }) };
    const profileBefore = (await call(customerGet, '/', { user: admin, params: { id } })).body;

    const r = await call(customerDelete, '/', { method: 'DELETE', user: steppedUp(admin), params: { id } });
    assert.equal(r.status, 204, JSON.stringify(r.body));

    const { raw, text } = await rawDump(id);
    assert.equal(raw.name, 'Deleted customer');
    for (const k of ['phoneEnc', 'phoneIndex', 'emailEnc', 'emailIndex', 'addressEnc', 'notes', 'measurements', 'measuredOn']) assert.equal(raw[k], undefined, k);
    assert.deepEqual(raw.idProofs, []);
    assert.ok(!text.includes('Aditi') && !text.includes('fittings'));
    const years = (raw.retainUntil.getTime() - raw.anonymisedAt.getTime()) / (365.25 * 86_400_000);
    assert.ok(years > 7.9 && years < 8.1, `retained ~8 years (${years})`);
    assert.equal(store.objects.has(`private:${key}`), false);

    // The books are untouched and still point at the record.
    assert.deepEqual({ orders: await Order.countDocuments({ customerId: id }), bookings: await Booking.countDocuments({ customerId: id }), payments: await Payment.countDocuments({ orderId }) }, before);
    const booking = (await Booking.findById(bookingId).lean())!;
    assert.equal(booking.lines[0]!.lineTotal, 10_000);
    assert.equal(booking.pickup?.idNote, undefined);
    const profileAfter = (await call(customerGet, '/', { user: admin, params: { id } })).body;
    assert.equal(profileAfter.customer.name, 'Deleted customer');
    assert.equal(profileAfter.totalSpend, profileBefore.totalSpend);
    assert.deepEqual(profileAfter.orders.map((o: { total: number }) => o.total), profileBefore.orders.map((o: { total: number }) => o.total));
    assert.equal(profileAfter.customer.phone, undefined);

    const wl = (await Wishlist.collection.findOne({ code: 'ABCDEF' }))!;
    assert.equal(wl.customerName, 'Deleted customer');
    assert.equal(wl.phoneEnc, undefined);
    assert.equal(wl.phoneIndex, undefined);
    assert.equal(await AuditLog.countDocuments({ action: 'customer.delete', entityId: id }), 1);
    // Gone from lists and search, refused for edits, harmless to repeat.
    assert.equal((await call(customersGet, '/api/customers', { user: admin })).body.total, 0);
    assert.equal((await call(customerPatch, '/', { method: 'PATCH', user: admin, params: { id }, body: { name: 'Back' } })).body.error.code, 'INVALID_TRANSITION');
    assert.equal((await call(customerDelete, '/', { method: 'DELETE', user: steppedUp(admin), params: { id } })).status, 204);
    assert.equal(await AuditLog.countDocuments({ action: 'customer.delete', entityId: id }), 1);
  });

  test('refused while a booking is reserved or out, or a deposit is still held', async () => {
    const out = await createCustomer();
    await makeRental(out, { status: 'picked_up' });
    assert.equal((await call(customerDelete, '/', { method: 'DELETE', user: steppedUp(admin), params: { id: out } })).body.error.code, 'INVALID_TRANSITION');
    const held = await createCustomer({ name: 'Held', phone: '+91 90000 00009', email: '' });
    await makeRental(held, { status: 'completed', depositRefunded: false });
    const r = await call(customerDelete, '/', { method: 'DELETE', user: steppedUp(admin), params: { id: held } });
    assert.equal(r.body.error.code, 'INVALID_TRANSITION');
    assert.equal(r.body.error.details.from, 'money_outstanding');
    assert.ok((await Customer.collection.findOne({ _id: new mongoose.Types.ObjectId(held) }))!.phoneEnc);
  });
});

describe('merge (POST /api/customers/[id]/merge)', () => {
  test('moves bookings and orders, fills missing contact details, re-seals ID proofs; the duplicate is gone', async () => {
    const keep = await createCustomer({ email: '' });
    const dup = await createCustomer({ name: 'Aditi R.', phone: '+91 91670 22841', email: 'aditi.old@example.com', address: '' });
    const { orderId } = await makeRental(dup);
    const proof = await addIdProof(dup, PDF, 'application/pdf');

    assert.equal((await call(mergePost, '/', { method: 'POST', user: steppedUp(admin), params: { id: dup }, body: { intoId: dup } })).body.error.code, 'INVALID_TRANSITION');
    const r = await call(mergePost, '/', { method: 'POST', user: steppedUp(admin), params: { id: dup }, body: { intoId: keep } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.customer.id, keep);
    assert.equal(r.body.bookings.length, 1);
    assert.equal(r.body.idProofs.length, 1);
    assert.equal(String((await Order.findById(orderId).lean())!.customerId), keep);

    const contact = (await call(contactGet, '/', { user: admin, params: { id: keep } })).body;
    assert.deepEqual(contact, { phone: PHONE, email: 'aditi.old@example.com', address: ADDRESS });
    const link = await call(proofGet, '/', { user: admin, params: { id: keep, proofId: proof.body.idProof.id } });
    assert.equal(link.status, 200);
    assert.equal((await call(customerGet, '/', { user: admin, params: { id: dup } })).body.error.code, 'NOT_FOUND');
    const { text } = await rawDump(dup);
    assert.ok(!text.includes('Aditi') && !text.includes('v1.'));
    // The duplicate's number is free again.
    assert.equal((await call(customersPost, '/', { method: 'POST', user: staff, body: { name: 'New', phone: '+91 91670 22841' } })).status, 200);
    assert.equal(await AuditLog.countDocuments({ action: 'customer.merge', entityId: keep }), 1);
  });
});

describe('profile and bookings', () => {
  test('money comes from the stored ledger; GET …/bookings pages the same summaries', async () => {
    const id = await createCustomer();
    await makeRental(id, { status: 'returned', rentPaid: 6_000, depositRefunded: false });
    const p = (await call(customerGet, '/', { user: staff, params: { id } })).body;
    assert.equal(p.balanceDue, 4_000);
    assert.equal(p.depositHeld, 5_000);
    assert.equal(p.totalSpend, 6_000);
    assert.equal(p.bookings[0].customerPhone, '•••• 3456');
    const b = (await call(bookingsGet, '/api/customers/x/bookings?page=1&pageSize=10', { user: staff, params: { id } })).body;
    assert.equal(b.total, 1);
    assert.deepEqual(b.items[0], p.bookings[0]);
    const filtered = (await call(customersGet, '/api/customers?filter=balance_due', { user: staff })).body;
    assert.deepEqual(filtered.items.map((c: { id: string }) => c.id), [id]);
    assert.equal((await call(customersGet, '/api/customers?filter=no_bookings', { user: staff })).body.total, 0);
  });
});

describe('migration: encrypt pre-B4 customers in place', () => {
  async function insertLegacy() {
    const ids = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
    await Customer.collection.insertMany([
      { _id: ids[0], name: 'Sneha Kapoor', phone: '+91 99300 11872', phoneKey: '9930011872', email: 'Sneha@Example.com', address: '3 Lake View', idProofs: [{ _id: new mongoose.Types.ObjectId(), kind: 'passport', fileName: 'p.png', contentType: 'image/png', size: 10, storageKey: 'id-proofs/legacy-1.png', uploadedBy: new mongoose.Types.ObjectId(admin.id), uploadedAt: new Date() }], measurementHistory: [], createdAt: new Date('2026-01-01') },
      { _id: ids[1], name: 'Sneha K', phone: '099300 11872', phoneKey: '9930011872', idProofs: [], measurementHistory: [], createdAt: new Date('2026-03-01') },
      { _id: ids[2], name: 'No contact', idProofs: [], measurementHistory: [], createdAt: new Date('2026-02-01') },
    ]);
    return ids.map(String);
  }

  test('no plaintext left; the older record keeps the phone, the newer becomes a legacy copy; idempotent', async () => {
    const [first, second, none] = (await insertLegacy()) as [string, string, string];
    assert.equal((await encryptLegacyCustomers({ dryRun: true })).pending, 2);
    assert.equal(await plaintextCustomerCount(), 2); // a dry run changes nothing

    const r1 = await encryptLegacyCustomers();
    assert.deepEqual(r1, { pending: 2, encrypted: 2, legacyDuplicates: 1, skipped: 0 });
    assert.equal(await plaintextCustomerCount(), 0);
    const dump = JSON.stringify(await Customer.collection.find({}).toArray());
    for (const plain of ['99300', '9930011872', 'sneha@', 'Lake View', 'legacy-1']) assert.ok(!dump.includes(plain), plain);
    const a = (await Customer.collection.findOne({ _id: new mongoose.Types.ObjectId(first) }))!;
    const b = (await Customer.collection.findOne({ _id: new mongoose.Types.ObjectId(second) }))!;
    assert.ok(a.phoneIndex && !a.legacyPhoneIndex);
    assert.ok(b.legacyPhoneIndex && !b.phoneIndex);
    assert.equal(a.phoneIndex, b.legacyPhoneIndex);
    assert.equal(openField(first, 'email', a.emailEnc), 'sneha@example.com');
    assert.equal(openProofKey(first, String(a.idProofs[0]._id), a.idProofs[0].storageKeyEnc), 'id-proofs/legacy-1.png');
    assert.equal((await Customer.collection.findOne({ _id: new mongoose.Types.ObjectId(none) }))!.phoneEnc, undefined);

    const r2 = await encryptLegacyCustomers();
    assert.deepEqual(r2, { pending: 0, encrypted: 0, legacyDuplicates: 0, skipped: 0 });
    assert.equal(JSON.stringify(await Customer.collection.find({}).toArray()), dump);

    // Both records answer a phone search; the duplicate card links them; the legacy copy can still be edited.
    const found = (await call(customersSearch, '/api/customers/search', { method: 'POST', user: staff, body: { q: '9930011872' } })).body.items.map((c: { name: string }) => c.name);
    assert.deepEqual(found, ['Sneha K', 'Sneha Kapoor']);
    const dups = (await call(duplicatesGet, '/', { user: staff, params: { id: second } })).body.items;
    assert.deepEqual(dups.map((d: { customer: { name: string }; matchedOn: string[] }) => [d.customer.name, d.matchedOn]), [['Sneha Kapoor', ['phone']]]);
    assert.equal((await call(customerPatch, '/', { method: 'PATCH', user: staff, params: { id: second }, body: { name: 'Sneha K.', phone: '099300 11872' } })).status, 200);
    // A new customer can't take the number from either.
    assert.equal((await call(customersPost, '/', { method: 'POST', user: staff, body: { name: 'Third', phone: '9930011872' } })).body.error.code, 'DUPLICATE_PHONE');
  });

  test('resumable: a run stopped half-way finishes on the next one', async () => {
    await insertLegacy();
    // Simulate a crash after the first document: run against a filter that only sees one.
    const first = await Customer.collection.findOne({ phone: { $exists: true } }, { sort: { createdAt: 1 } });
    await Customer.collection.updateOne({ _id: first!._id }, { $set: { createdAt: new Date('2025-01-01') } });
    const all = await Customer.collection.find({ phone: { $exists: true } }).toArray();
    // Encrypt only the first by hiding the second temporarily.
    await Customer.collection.updateOne({ _id: all[1]!._id }, { $rename: { phone: 'phoneHidden' }, $unset: { phoneKey: '' } });
    assert.equal((await encryptLegacyCustomers()).encrypted, 1);
    await Customer.collection.updateOne({ _id: all[1]!._id }, { $rename: { phoneHidden: 'phone' }, $set: { phoneKey: '9930011872' } });
    const r = await encryptLegacyCustomers();
    assert.equal(r.encrypted, 1);
    assert.equal(r.legacyDuplicates, 1);
    assert.equal(await plaintextCustomerCount(), 0);
  });
});
