import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { GET as cronGet } from '@/app/api/cron/daily/route';
import { GET as customerGet } from '@/app/api/customers/[id]/route';
import { GET as contactGet } from '@/app/api/customers/[id]/contact/route';
import { GET as customersGet, POST as customersPost } from '@/app/api/customers/route';
import { POST as customersSearch } from '@/app/api/customers/search/route';
import { GET as healthGet } from '@/app/api/health/route';
import { GET as inviteGet } from '@/app/api/invites/[token]/route';
import { GET as auditGet } from '@/app/api/audit/route';
import { POST as loginPost } from '@/app/api/auth/login/route';
import { POST as passwordChange } from '@/app/api/auth/password/change/route';
import { POST as inviteSend } from '@/app/api/users/[id]/invite/route';
import { POST as usersPost } from '@/app/api/users/route';
import { AUDIT_RETENTION_DAYS, AuditLog } from '@/models/AuditLog';
import { AuthSession } from '@/models/AuthSession';
import { Booking } from '@/models/Booking';
import { Customer } from '@/models/Customer';
import { Product } from '@/models/Product';
import { User } from '@/models/User';
import { Wishlist } from '@/models/Wishlist';
import type { UserActor } from './actor';
import { apiRoute } from './api-route';
import { addDays } from '@/lib/dates';
import { blindIndex, encrypt } from './crypto';
import { sealProofKey } from './customer-pii';
import { setPwnedFetch } from './breached';
import { appCollections, appRole, migrateRole } from './db-roles';
import { privilegedRoles } from './db';
import { actorOf, getAuthContext } from './guard';
import { documentLinkToken, openDocumentLink } from './documents';
import { env, EnvError, mongoUriProblems, resetEnvCache } from './env';
import { rotateDataKey, staleRecordCount } from './key-rotation';
import { logJob, routeLabel, scrubText, setLogSink } from './log';
import { findOverbookings } from './overbooking';
import { storeToday } from './product-availability';
import { hash as bcryptHash } from '@node-rs/bcrypt';
import { BCRYPT_COST, hashPassword, needsRehash, verifyPassword } from './password';
import { verifyDatabase } from './restore-check';
import { invalidateStoreSettings } from './settings';
import { startTestDb } from './test/mongo';
import { admin, ORIGIN, read, request, staff, useTestSessions } from './test/requests';
import { revokeSessionsForIncident } from './users';
import { phoneContext } from './wishlists';

/*
 * B8 definition of done, the server side: structured logs with request ids and no personal data,
 * the events the alerts count, a health check that says nothing about versions, the database
 * settings production insists on (TLS + SCRAM-SHA-256, no privileged user, append-only grants, the
 * audit TTL), DATA_ENCRYPTION_KEY rotation v1 → v2 with a resumable job, the double-booking
 * detector and restore check the runbooks use, incident sign-out, step-up before handing out
 * Admin access, and the security suites CI must keep running. The database roles themselves are
 * proven against an auth-enabled server in b8-database.server-test.ts; the route matrix in
 * b8-matrix.server-test.ts.
 */

let db: Awaited<ReturnType<typeof startTestDb>>;
const K1 = randomBytes(32).toString('base64');
const K2 = randomBytes(32).toString('base64');
const PASSWORD = 'Ivory-Lace-2026!';
let lines: string[] = [];

const steppedUp = (u: UserActor): UserActor => ({ ...u, stepUpAt: Date.now() });

function useKeys(keys: { current: string; version?: number; previous?: string }) {
  process.env.DATA_ENCRYPTION_KEY = keys.current;
  process.env.DATA_ENCRYPTION_KEY_VERSION = String(keys.version ?? 1);
  if (keys.previous) process.env.DATA_ENCRYPTION_KEY_PREVIOUS = keys.previous;
  else delete process.env.DATA_ENCRYPTION_KEY_PREVIOUS;
  resetEnvCache();
}

type Handler = (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;
async function call(h: Handler, path: string, opts: { method?: string; user?: UserActor; body?: unknown; params?: Record<string, string>; headers?: Record<string, string> } = {}) {
  const method = opts.method ?? (opts.body === undefined ? 'GET' : 'POST');
  return read(await h(request(path, { method, user: opts.user, body: opts.body, headers: opts.headers }), { params: Promise.resolve(opts.params ?? {}) }));
}

const parsed = () => lines.map((l) => JSON.parse(l) as Record<string, unknown>);

before(async () => {
  useKeys({ current: K1 });
  process.env.HASH_PEPPER = 'b8-test-pepper-'.padEnd(40, 'x');
  process.env.AUTH_SECRET = 'b8-auth-secret-'.padEnd(40, 'x');
  process.env.CRON_SECRET = 'b8-cron-secret-'.padEnd(40, 'x');
  resetEnvCache();
  db = await startTestDb();
  useTestSessions();
});
after(async () => {
  setLogSink();
  await db.stop();
  for (const k of ['DATA_ENCRYPTION_KEY', 'DATA_ENCRYPTION_KEY_VERSION', 'DATA_ENCRYPTION_KEY_PREVIOUS', 'HASH_PEPPER', 'AUTH_SECRET', 'CRON_SECRET', 'SLOW_QUERY_MS', 'VERCEL_ENV']) delete process.env[k];
  resetEnvCache();
});
beforeEach(async () => {
  await db.reset();
  invalidateStoreSettings();
  useKeys({ current: K1 });
  lines = [];
  setLogSink((line) => lines.push(line));
  for (const [u, name] of [[staff, 'Priya Sharma'], [admin, 'Meera Krishnan']] as const) {
    await User.create({ _id: u.id, name, email: `${u.role}@bridalvault.test`, role: u.role, status: 'active', passwordHash: await hashPassword(PASSWORD), passwordChangedAt: new Date() });
  }
});
afterEach(() => setLogSink());

/* ---------- logs ---------- */

describe('logs: one JSON line per event, joined by request id, nothing personal', () => {
  test('a request logs http.request with its id and the route as declared: a token in the path never reaches the log', async () => {
    const token = 'tok_' + randomBytes(24).toString('base64url');
    const r = await call(inviteGet, `/api/invites/${token}?utm=${token}`, { params: { token } });
    const line = parsed().find((l) => l.event === 'http.request')!;
    assert.equal(line.route, '/api/invites/[token]');
    assert.equal(line.requestId, r.headers.get('x-request-id'));
    assert.equal(line.status, r.status);
    assert.ok(typeof line.ts === 'string' && typeof line.ms === 'number');
    assert.ok(!lines.join('\n').includes(token));
  });

  test('routeLabel names every kind of segment', () => {
    assert.equal(routeLabel('/api/customers/66aa/id-proofs/77bb', { id: '66aa', proofId: '77bb' }), '/api/customers/[id]/id-proofs/[proofId]');
    assert.equal(routeLabel('/api/dev/storage/public/a/b.webp', { path: ['public', 'a', 'b.webp'] }), '/api/dev/storage/[...path]');
  });

  test('a request id the client could use to forge log lines is replaced with our own', async () => {
    const r = await call(healthGet, '/api/health', { headers: { 'x-vercel-id': 'x" ,"level":"info' } });
    assert.match(r.headers.get('x-request-id')!, /^[0-9a-f-]{36}$/);
    const fine = await call(healthGet, '/api/health', { headers: { 'x-vercel-id': 'bom1::iad1::abc12-1732000000000-0f1e2d' } });
    assert.equal(fine.headers.get('x-request-id'), 'bom1::iad1::abc12-1732000000000-0f1e2d');
  });

  test('a wrong password logs auth.login_failed with the reason, never the email or the password', async () => {
    const r = await call(loginPost, '/api/auth/login', { method: 'POST', body: { email: 'staff@bridalvault.test', password: 'Not-The-Password-1!' } });
    assert.equal(r.status, 401);
    const failed = parsed().find((l) => l.event === 'auth.login_failed')!;
    assert.equal(failed.reason, 'wrong_password');
    assert.equal(failed.level, 'warn');
    const all = lines.join('\n');
    assert.ok(!all.includes('staff@bridalvault.test') && !all.includes('Not-The-Password-1!'));
  });

  test('a refused permission logs authz.denied with the permission and role', async () => {
    await call(auditGet, '/api/audit', { user: staff });
    const denied = parsed().find((l) => l.event === 'authz.denied')!;
    assert.deepEqual([denied.permission, denied.actorRole, denied.route], ['audit:read', 'staff', '/api/audit']);
  });

  test('customer contact details never reach a log line, even through search and the contact view', async () => {
    const made = await call(customersPost, '/api/customers', { method: 'POST', user: staff, body: { name: 'Aditi Rao', phone: '+91 98201 23456', email: 'aditi.rao@example.com', address: '12 Lake Road, Pune' } });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    await call(customersSearch, '/api/customers/search', { method: 'POST', user: staff, body: { q: '9820123456' } });
    await call(customersSearch, '/api/customers/search', { method: 'POST', user: staff, body: { q: 'aditi.rao@example.com' } });
    assert.equal((await call(customersGet, '/api/customers?q=9820123456', { user: staff })).status, 400, 'never in a URL');
    await call(contactGet, '/', { user: staff, params: { id: made.body.customer.id } });
    const all = lines.join('\n');
    for (const secret of ['98201', '23456', 'aditi.rao', 'Lake Road']) assert.ok(!all.includes(secret), secret);
  });

  test('scrubText removes emails, phone numbers and tokens and keeps dates and ids', () => {
    const out = scrubText('to aditi@example.com, +91 98201 23456, tok 3q2+7w_Nn8abcdefghijABCDEFGHIJ0123456789 on 2026-11-19 for 66010000000000000000000a');
    assert.equal(out, 'to [email], [number], tok 3q2+[token] on 2026-11-19 for 66010000000000000000000a');
  });

  test('a crash answers 500 with only a request id, and logs http.error (scrubbed) at error level', async () => {
    const boom = apiRoute({ permission: 'public', auth: 'public' }, async () => {
      throw new Error('could not reach aditi@example.com');
    });
    const r = await read(await boom(request('/api/boom')));
    assert.equal(r.status, 500);
    assert.deepEqual(Object.keys(r.body.error.details), ['requestId']);
    assert.ok(!JSON.stringify(r.body).includes('aditi'));
    const err = parsed().find((l) => l.event === 'http.error')!;
    assert.equal(err.level, 'error');
    assert.match(String(err.error), /could not reach \[email\]/);
    assert.equal(parsed().find((l) => l.event === 'http.request')!.level, 'error');
  });

  test('a slow database command logs db.slow_query with its collection and the request that ran it', async () => {
    process.env.SLOW_QUERY_MS = '15';
    resetEnvCache();
    try {
      await Customer.collection.insertOne({ name: 'Slow' });
      const slow = apiRoute({ permission: 'public', auth: 'public' }, async () => {
        await Customer.collection.find({ $where: 'sleep(30) || true' }).toArray();
        return { ok: true };
      });
      const r = await read(await slow(request('/api/slow')));
      // Under load other commands can cross the threshold too; this one is the find.
      const line = parsed().find((l) => l.event === 'db.slow_query' && l.collection === 'customers' && l.command === 'find')!;
      assert.ok(line, lines.join('\n'));
      assert.ok(Number(line.ms) >= 15);
      assert.equal(line.requestId, r.headers.get('x-request-id'));
      assert.ok(!JSON.stringify(line).includes('sleep'), 'the filter is never logged');
    } finally {
      delete process.env.SLOW_QUERY_MS;
      resetEnvCache();
    }
  });

  test('the daily job logs cron.completed; a job that throws logs cron.failed and still fails', async () => {
    const r = await call(cronGet, '/api/cron/daily', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    assert.equal(r.status, 200);
    const done = parsed().find((l) => l.event === 'cron.completed')!;
    assert.equal(done.job, 'daily');
    assert.equal(typeof done.ms, 'number');
    await assert.rejects(logJob('daily', async () => Promise.reject(new Error('mail provider down'))));
    const failed = parsed().find((l) => l.event === 'cron.failed')!;
    assert.deepEqual([failed.level, failed.job], ['error', 'daily']);
  });
});

/* ---------- health ---------- */

describe('health check', () => {
  test('answers { ok, time } and nothing about versions, builds or the stack', async () => {
    const r = await call(healthGet, '/api/health');
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.body).sort(), ['ok', 'time']);
    for (const h of ['x-powered-by', 'server', 'x-nextjs-version']) assert.equal(r.headers.get(h), null, h);
    assert.match(readFileSync(join(process.cwd(), 'next.config.ts'), 'utf8'), /poweredByHeader:\s*false/);
  });

  test('every JSON answer is no-store and downloads rather than renders if opened as a page (ASVS 14.4.2)', async () => {
    const r = await call(healthGet, '/api/health');
    assert.equal(r.headers.get('content-disposition'), 'attachment; filename="api.json"');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('content-type'), 'application/json; charset=utf-8');
  });
});

/* ---------- step-up before handing out Admin access (D-357) ---------- */

describe('step-up before an invite makes an Admin or a link sets someone’s password', () => {
  test('inviting an Admin needs a step-up; inviting Staff does not', async () => {
    const body = (role: string, n: number) => ({ name: `New ${role}`, email: `new${n}@example.com`, phone: '+91 98201 2345' + n, role });
    const noStep = await call(usersPost, '/api/users', { method: 'POST', user: admin, body: body('admin', 1) });
    assert.deepEqual([noStep.status, noStep.body.error.code], [401, 'STEP_UP_REQUIRED']);
    assert.equal((await call(usersPost, '/api/users', { method: 'POST', user: steppedUp(admin), body: body('admin', 2) })).status, 201);
    assert.equal((await call(usersPost, '/api/users', { method: 'POST', user: admin, body: body('staff', 3) })).status, 201);
  });

  test('a reset link for someone else needs a step-up; a fresh invite link does not', async () => {
    const reset = await call(inviteSend, '/', { method: 'POST', user: admin, params: { id: staff.id }, body: { purpose: 'reset' } });
    assert.equal(reset.body.error.code, 'STEP_UP_REQUIRED');
    assert.equal((await call(inviteSend, '/', { method: 'POST', user: steppedUp(admin), params: { id: staff.id }, body: { purpose: 'reset' } })).status, 200);
  });
});

/* ---------- passwords: a pepper outside the database (ASVS 2.4.5, D-358) ---------- */

describe('password hashes carry a pepper the database doesn’t hold', () => {
  test('a stored hash is peppered: with the database alone (another pepper) it verifies nothing', async () => {
    const stored = await hashPassword(PASSWORD);
    assert.ok(stored.startsWith(`p2:$2b$${BCRYPT_COST}$`));
    assert.ok(await verifyPassword(stored, PASSWORD));
    assert.equal(needsRehash(stored), false);
    process.env.HASH_PEPPER = 'someone-elses-pepper-'.padEnd(40, 'y');
    resetEnvCache();
    try {
      assert.equal(await verifyPassword(stored, PASSWORD), false);
    } finally {
      process.env.HASH_PEPPER = 'b8-test-pepper-'.padEnd(40, 'x');
      resetEnvCache();
    }
  });

  test('a hash from before the pepper still signs in once, and is re-hashed with it', async () => {
    // Unpeppered: bcrypt over the base64 sha256 pre-hash (password.ts).
    const legacy = await bcryptHash(createHash('sha256').update(PASSWORD.normalize('NFKC')).digest('base64'), { cost: BCRYPT_COST });
    await User.updateOne({ _id: staff.id }, { $set: { passwordHash: legacy } });
    assert.ok(needsRehash(legacy));
    const r = await call(loginPost, '/api/auth/login', { method: 'POST', body: { email: 'staff@bridalvault.test', password: PASSWORD } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const after = (await User.findById(staff.id).select('+passwordHash').lean())!.passwordHash!;
    assert.ok(after.startsWith('p2:'));
    assert.ok(await verifyPassword(after, PASSWORD));
  });
});

describe('a breached password found at sign-in must be changed first (ASVS 2.1.7, D-361)', () => {
  test('the session is limited to changing it, the flag survives a sign-in, a new password clears it', async () => {
    const suffix = createHash('sha1').update(PASSWORD).digest('hex').toUpperCase().slice(5);
    setPwnedFetch(async () => new Response(`${suffix}:42\r\n0000000000000000000000000000000000A:0`));
    try {
      const login = async () => {
        const r = await loginPost(request('/api/auth/login', { method: 'POST', body: { email: 'staff@bridalvault.test', password: PASSWORD } }));
        return { body: (await read(r.clone())).body, cookie: r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
      };
      const first = await login();
      assert.deepEqual([first.body.session.user.mustChangePassword, first.body.session.user.passwordChangeReason], [true, 'breached']);
      assert.ok(await AuditLog.exists({ action: 'user.password.breached', entityId: staff.id }));
      // The check passes now (API down, say): the account still has to change it.
      setPwnedFetch(null);
      const again = await login();
      assert.equal(again.body.session.user.passwordChangeReason, 'breached');
      const ctx = (await getAuthContext(request('/api/me', { headers: { cookie: again.cookie } })))!;
      assert.deepEqual([ctx.user.mustChangePassword, ctx.user.passwordChangeReason], [true, 'breached']);
      const actor = actorOf(ctx);
      assert.equal((await call(customersGet, '/api/customers', { user: actor })).body.error.code, 'PASSWORD_CHANGE_REQUIRED');
      const changed = await call(passwordChange, '/api/auth/password/change', { method: 'POST', user: actor, body: { currentPassword: PASSWORD, password: 'Seed-Pearl-Veil-77!', confirm: 'Seed-Pearl-Veil-77!' } });
      assert.ok(changed.status < 300, JSON.stringify(changed.body));
      assert.equal((await User.findById(staff.id).lean())!.passwordBreachedAt, null);
    } finally {
      setPwnedFetch(undefined);
    }
  });
});

/* ---------- DATA_ENCRYPTION_KEY rotation ---------- */

describe('DATA_ENCRYPTION_KEY rotation v1 → v2 (key-rotation.md §2)', () => {
  async function customer(name: string, phone: string, email: string) {
    const r = await call(customersPost, '/api/customers', { method: 'POST', user: staff, body: { name, phone, email } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return String(r.body.customer.id);
  }
  const search = async (q: string) => (await call(customersSearch, '/api/customers/search', { method: 'POST', user: staff, body: { q } })).body.items.map((c: { id: string }) => c.id);
  const contact = async (id: string) => (await call(contactGet, '/', { user: staff, params: { id } })).body;
  const sealedFields = async () =>
    (await Customer.collection.find({}).toArray()).flatMap((c) => [c.phoneEnc, c.emailEnc, ...(c.idProofs ?? []).map((p: { storageKeyEnc: string }) => p.storageKeyEnc)].filter(Boolean)) as string[];

  test('reads, searches, duplicate checks and document links keep working during the job; a stopped job resumes; then the old key can go', async () => {
    const a = await customer('Aditi Rao', '+91 98201 11111', 'aditi@example.com');
    const b = await customer('Bhavna Iyer', '+91 98201 22222', 'bhavna@example.com');
    const c = await customer('Chitra Nair', '+91 98201 33333', 'chitra@example.com');
    const proofId = new mongoose.Types.ObjectId();
    await Customer.collection.updateOne({ _id: new mongoose.Types.ObjectId(a) }, { $set: { idProofs: [{ _id: proofId, kind: 'aadhaar', storageKeyEnc: sealProofKey(a, String(proofId), 'id-proofs/a.jpg'), uploadedAt: new Date() }] } });
    const wishlistId = new mongoose.Types.ObjectId();
    await Wishlist.collection.insertOne({ _id: wishlistId, code: 'HJKMNP', phoneEnc: encrypt('+91 98201 44444', phoneContext(String(wishlistId))), phoneIndex: blindIndex('9820144444', 'customer.phone') });
    const oldLink = documentLinkToken('documents/1/invoice.pdf', 'invoice.pdf').token;
    assert.ok((await sealedFields()).every((s) => s.startsWith('v1.')));

    // Deploy: the new key is current (v2), the old one stays as the previous key.
    useKeys({ current: K2, version: 2, previous: K1 });
    assert.equal((await contact(a)).phone, '+91 98201 11111');
    assert.deepEqual(await search('9820111111'), [a]);
    assert.deepEqual(await search('bhavna@example.com'), [b]);
    assert.ok(openDocumentLink(oldLink), 'a link sent before the rotation still opens');
    const d = await customer('Divya Menon', '+91 98201 55555', 'divya@example.com');
    assert.ok((await Customer.collection.findOne({ _id: new mongoose.Types.ObjectId(d) }))!.phoneEnc.startsWith('v2.'));
    const dup = await call(customersPost, '/api/customers', { method: 'POST', user: staff, body: { name: 'Again', phone: '98201 33333' } });
    assert.equal(dup.body.error.code, 'DUPLICATE_PHONE', 'an old-key index still counts as taken');
    assert.equal(await staleRecordCount(), 4); // 3 customers (phone, email, one ID proof) + 1 wishlist

    // The job, stopped after one record, then run to the end, then again.
    const first = await rotateDataKey({ limit: 1 });
    assert.equal(first.rotated, 1);
    assert.ok(first.remaining > 0);
    assert.deepEqual(await search('9820133333'), [c], 'half-way: both kinds of record are found');
    const rest = await rotateDataKey();
    assert.deepEqual([rest.remaining, rest.failed, rest.changedMeanwhile], [0, 0, 0]);
    assert.equal((await rotateDataKey()).rotated, 0, 'a second run changes nothing');
    assert.ok((await sealedFields()).every((s) => s.startsWith('v2.')));
    const stored = await Customer.collection.findOne({ _id: new mongoose.Types.ObjectId(a) });
    assert.equal(stored!.phoneIndex, blindIndex('9820111111', 'customer.phone'));
    assert.equal((await Wishlist.collection.findOne({ _id: wishlistId }))!.phoneIndex, blindIndex('9820144444', 'customer.phone'));

    // The old key is removed: everything still opens and is found; old emailed links stop (documented).
    useKeys({ current: K2, version: 2 });
    assert.equal((await contact(a)).phone, '+91 98201 11111');
    assert.deepEqual(await search('chitra@example.com'), [c]);
    assert.equal((await call(customerGet, '/', { user: staff, params: { id: b } })).status, 200);
    assert.equal(openDocumentLink(oldLink), null);
    assert.ok(openDocumentLink(documentLinkToken('documents/1/invoice.pdf', 'invoice.pdf').token));

    // Rolling back to the old key alone can't read what v2 sealed.
    useKeys({ current: K1 });
    assert.equal((await contact(a)).phone, undefined);
  });

  test('a value that opens with neither key is reported and left untouched', async () => {
    const stray = randomBytes(32).toString('base64');
    useKeys({ current: stray });
    const id = new mongoose.Types.ObjectId();
    const phoneEnc = encrypt('+91 98201 66666', `customer:${id}:phone`);
    await Customer.collection.insertOne({ _id: id, name: 'Stray', phoneEnc });
    useKeys({ current: K2, version: 2, previous: K1 });
    const r = await rotateDataKey();
    assert.deepEqual([r.failed, r.rotated], [1, 0]);
    assert.equal((await Customer.collection.findOne({ _id: id }))!.phoneEnc, phoneEnc);
  });
});

/* ---------- database settings ---------- */

describe('database settings production insists on (database-hardening.md)', () => {
  test('MONGODB_URI: TLS with certificate checks and SCRAM-SHA-256', () => {
    const ok = 'mongodb+srv://bv_app:pw@cluster0.abcde.mongodb.net/bridal_vault?retryWrites=true&authMechanism=SCRAM-SHA-256';
    assert.deepEqual(mongoUriProblems('MONGODB_URI', ok), []);
    assert.deepEqual(mongoUriProblems('MONGODB_URI', 'mongodb://h1,h2/db?replicaSet=rs0&tls=true&authMechanism=SCRAM-SHA-256'), []);
    assert.equal(mongoUriProblems('MONGODB_URI', 'mongodb://h1/db?authMechanism=SCRAM-SHA-256').length, 1, 'plain mongodb:// without tls=true');
    assert.equal(mongoUriProblems('MONGODB_URI', `${ok}&tls=false`).length, 1);
    assert.equal(mongoUriProblems('MONGODB_URI', `${ok}&tlsAllowInvalidCertificates=true`).length, 1);
    // D-379: connectDb() asks for SCRAM-SHA-256 itself; only another mechanism in the URI is refused.
    assert.deepEqual(mongoUriProblems('MONGODB_URI', ok.replace('&authMechanism=SCRAM-SHA-256', '')), []);
    assert.equal(mongoUriProblems('MONGODB_URI', ok.replace('SCRAM-SHA-256', 'SCRAM-SHA-1')).length, 1, 'SCRAM-SHA-1 asked for');
    // D-380: a shared-tier cluster may use SCRAM-SHA-1, but TLS and the other mechanisms stay refused.
    assert.deepEqual(mongoUriProblems('MONGODB_URI', ok.replace('SCRAM-SHA-256', 'SCRAM-SHA-1'), true), []);
    assert.equal(mongoUriProblems('MONGODB_URI', ok.replace('SCRAM-SHA-256', 'PLAIN'), true).length, 1);
    assert.equal(mongoUriProblems('MONGODB_URI', `${ok}&tls=false`, true).length, 1);
    assert.ok(!mongoUriProblems('MONGODB_URI', 'mongodb://h1/db').join().includes('pw'));
  });

  test('the running app refuses cluster, admin, owner and plain readWrite roles', () => {
    assert.deepEqual(privilegedRoles([{ role: 'bv_app', db: 'admin' }]), []);
    assert.deepEqual(privilegedRoles([{ role: 'read', db: 'bridal_vault' }]), []);
    for (const role of ['atlasAdmin', 'root', 'readWriteAnyDatabase', 'dbOwner', 'dbAdmin', 'readWrite', 'clusterAdmin']) assert.equal(privilegedRoles([{ role, db: 'admin' }]).length, 1, role);
    // D-380: a shared-tier cluster allows readWrite on the app's own database only; admin roles stay refused.
    assert.deepEqual(privilegedRoles([{ role: 'readWrite', db: 'bridal_vault' }], 'bridal_vault'), []);
    assert.equal(privilegedRoles([{ role: 'readWrite', db: 'other' }], 'bridal_vault').length, 1);
    for (const role of ['atlasAdmin', 'readWriteAnyDatabase', 'dbOwner']) assert.equal(privilegedRoles([{ role, db: 'bridal_vault' }], 'bridal_vault').length, 1, role);
  });

  test('bv_app: find + insert only on every append-only collection, no database-wide or admin actions; bv_migrate: no documents', () => {
    const role = appRole('bridal_vault');
    const byColl = new Map(role.privileges.map((p) => [p.resource.collection, p.actions]));
    for (const c of ['auditlogs', 'payments', 'receipts', 'returnrecords']) assert.deepEqual(byColl.get(c), ['find', 'insert'], c);
    assert.deepEqual(byColl.get('bookings'), ['find', 'insert', 'update', 'remove']);
    assert.equal(byColl.size, appCollections().length);
    assert.ok(role.privileges.every((p) => p.resource.collection !== '' && p.resource.db === 'bridal_vault'));
    const migrate = migrateRole('bridal_vault').privileges.flatMap((p) => p.actions);
    for (const a of ['find', 'insert', 'update', 'remove', 'dropCollection', 'dropDatabase', 'createUser']) assert.ok(!migrate.includes(a), a);
  });

  test('audit rows are kept two years, then removed by the database (TTL on `at`)', async () => {
    assert.equal(AUDIT_RETENTION_DAYS, 730);
    const ttl = (await AuditLog.collection.indexes()).find((i) => Object.keys(i.key).join() === 'at');
    assert.equal(ttl?.expireAfterSeconds, 730 * 86_400);
  });
});

/* ---------- runbook tools ---------- */

describe('runbook tools', () => {
  async function product(stockQty = 1) {
    return Product.create({ name: 'Ivory gown', sku: `SKU-${randomBytes(3).toString('hex')}`, category: new mongoose.Types.ObjectId(), tracking: stockQty > 1 ? 'quantity' : 'unique', stockQty, usableQty: stockQty, rentable: true, sellable: false, rentalPrice: 10_000, rentalPriceUnit: 'per_rental', bufferDays: 2, status: 'active' });
  }
  async function booking(productId: unknown, n: number, start: string, end: string, status = 'reserved') {
    const day = (s: string) => new Date(`${s}T00:00:00Z`);
    return Booking.create({
      bookingNumber: `BK-T-${n}`,
      orderId: new mongoose.Types.ObjectId(),
      customerId: new mongoose.Types.ObjectId(),
      createdBy: new mongoose.Types.ObjectId(admin.id),
      status,
      lines: [{ productId, nameSnapshot: 'Ivory gown', qty: 1, unitPrice: 10_000, depositAmount: 0, bufferDays: 2, priceUnit: 'per_rental', rentalDays: 1, lineTotal: 10_000, startDate: day(start), endDate: day(end), blockedFrom: day(start), blockedUntil: day(end) }],
    });
  }

  test('the double-booking check finds two bookings on a one-unit dress that skipped checkout, and ignores cancelled ones', async () => {
    const p = await product();
    await booking(p._id, 1, '2030-03-01', '2030-03-05');
    await booking(p._id, 2, '2030-03-06', '2030-03-08'); // 03-05 + 2 buffer days blocks through 03-07
    await booking(p._id, 3, '2030-03-20', '2030-03-22', 'cancelled');
    await booking(p._id, 4, '2030-03-21', '2030-03-22');
    const found = await findOverbookings();
    assert.equal(found.length, 1);
    assert.deepEqual([found[0]!.kind, found[0]!.day, found[0]!.blocked, found[0]!.bookingNumbers], ['overbooked', '2030-03-06', 2, ['BK-T-1', 'BK-T-2']]);
    await Product.updateOne({ _id: p._id }, { $set: { stockQty: 2, usableQty: 1 } });
    assert.deepEqual((await findOverbookings()).map((o) => o.kind), ['short']);
  });

  test('an overdue item still out that runs into the next booking is a late return, not a double-booking', async () => {
    const p = await product();
    const today = await storeToday();
    await booking(p._id, 5, addDays(today, -5), addDays(today, -2), 'picked_up'); // stored window ends today
    await booking(p._id, 6, addDays(today, 1), addDays(today, 2));
    const found = await findOverbookings();
    assert.deepEqual(found.map((o) => [o.kind, o.day]), [['late_return', addDays(today, 1)]]);
    assert.ok((await verifyDatabase()).checks.find((c) => c.name === 'no product booked beyond its stock')!.ok);
  });

  test('the daily job raises booking.overbooked when a product is booked beyond its stock', async () => {
    const p = await product();
    await booking(p._id, 7, '2030-05-01', '2030-05-03');
    await booking(p._id, 8, '2030-05-02', '2030-05-04');
    const r = await call(cronGet, '/api/cron/daily', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    assert.equal(r.body.overbooked, 1);
    const alert = parsed().find((l) => l.event === 'booking.overbooked')!;
    assert.deepEqual([alert.level, alert.day, alert.bookings], ['error', '2030-05-02', ['BK-T-7', 'BK-T-8']]);
  });

  test('the restore check passes on a whole database and fails without the right key or with an index missing', async () => {
    await call(customersPost, '/api/customers', { method: 'POST', user: staff, body: { name: 'Aditi Rao', phone: '+91 98201 11111', email: 'aditi@example.com' } });
    const good = await verifyDatabase();
    assert.ok(good.ok, JSON.stringify(good.checks.filter((c) => !c.ok)));
    useKeys({ current: K2 });
    const wrongKey = await verifyDatabase();
    assert.equal(wrongKey.checks.find((c) => c.name.startsWith('encrypted values'))!.ok, false);
    useKeys({ current: K1 });
    await Customer.collection.dropIndex('phoneIndex_1');
    try {
      const missing = await verifyDatabase();
      assert.equal(missing.checks.find((c) => c.name === 'indexes customers')!.ok, false);
    } finally {
      await Customer.syncIndexes();
    }
  });

  test('incident sign-out ends every session (or one person’s), bumps sessionVersion and is audited', async () => {
    const mk = (userId: string) => AuthSession.create({ tokenHash: randomBytes(16).toString('hex'), userId, sessionVersion: 0, lastSeenAt: new Date(), expiresAt: new Date(Date.now() + 3_600_000) });
    await Promise.all([mk(staff.id), mk(staff.id), mk(admin.id)]);
    assert.deepEqual(await revokeSessionsForIncident({ userId: staff.id }), { users: 1, revoked: 2 });
    assert.equal(await AuthSession.countDocuments({ revokedAt: null }), 1);
    assert.deepEqual(await revokeSessionsForIncident(), { users: 2, revoked: 1 });
    assert.equal(await AuthSession.countDocuments({ revokedAt: null }), 0);
    assert.equal(await AuthSession.countDocuments({ revokedReason: 'incident' }), 3);
    assert.equal((await User.findById(staff.id).lean())!.sessionVersion, 2);
    assert.equal(await AuditLog.countDocuments({ action: 'session.revoke', reason: 'incident', actorType: 'system' }), 2);
  });
});

/* ---------- leftovers and CI ---------- */

describe('dev-only routes and CI', () => {
  test('on Vercel, production refuses to start without TRUST_PROXY (go-live, D-374)', (t) => {
    const saved = { ...process.env };
    const production = {
      NODE_ENV: 'production',
      VERCEL: '1',
      MONGODB_URI: 'mongodb+srv://bv_app:pw@cluster0.abcde.mongodb.net/bridal_vault?retryWrites=true&authMechanism=SCRAM-SHA-256',
      APP_URL: 'https://pos.example.com',
      AUTH_SECRET: 'a'.repeat(40),
      DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
      HASH_PEPPER: 'p'.repeat(40),
      CRON_SECRET: 'c'.repeat(40),
      RESEND_API_KEY: 're_test',
      EMAIL_FROM_DOMAIN: 'mail.example.com',
      CLOUDINARY_CLOUD_NAME: 'tbv-test',
      CLOUDINARY_API_KEY: '123456789012345',
      CLOUDINARY_API_SECRET: 's'.repeat(27),
    };
    t.after(() => {
      for (const k of [...Object.keys(production), 'TRUST_PROXY']) delete process.env[k];
      Object.assign(process.env, saved);
      resetEnvCache();
    });
    Object.assign(process.env, production, { TRUST_PROXY: 'false' });
    resetEnvCache();
    assert.throws(() => env(), (e: unknown) => e instanceof EnvError && e.problems.some((p) => p.startsWith('TRUST_PROXY')));
    process.env.TRUST_PROXY = 'true';
    resetEnvCache();
    assert.equal(env().TRUST_PROXY, true);
    // Off Vercel (another host) the flag stays the operator's choice.
    delete process.env.VERCEL;
    process.env.TRUST_PROXY = 'false';
    resetEnvCache();
    assert.equal(env().TRUST_PROXY, false);
  });

  test('no mocks ship (go-live): no mock services, mock auth or dev wishlist store; the only dev API route is the local storage stand-in', () => {
    const root = process.cwd();
    for (const gone of ['src/services/mock', 'src/services/config.ts', 'src/lib/auth/mock.ts', 'src/lib/auth/mock-cookie.ts', 'src/lib/dev-wishlist-store.ts', 'src/app/api/dev/wishlists']) {
      assert.equal(existsSync(join(root, gone)), false, `${gone} should be deleted`);
    }
    assert.deepEqual(readdirSync(join(root, 'src/app/api/dev')), ['storage']);
  });

  test('the security regression suites of B1, B2, B4, B5, B6, B7 and B8 exist, hold tests, and CI runs them', () => {
    const suites = ['b1-security', 'b2-account', 'b4-customers', 'b5-bookings', 'b6-kiosk', 'b7-documents', 'b8-security', 'b8-matrix', 'b8-database', 'routes', 'api-route'];
    for (const s of suites) {
      const file = join(process.cwd(), 'src/server', `${s}.server-test.ts`);
      assert.ok(existsSync(file), s);
      assert.ok((readFileSync(file, 'utf8').match(/\btest\(/g) ?? []).length >= 5, `${s} holds tests`);
    }
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    assert.match(pkg.scripts['test:server']!, /src\/\*\*\/\*\.server-test\.ts/);
    const ci = readFileSync(join(process.cwd(), '.github/workflows/ci.yml'), 'utf8');
    for (const step of ['npm run typecheck', 'npm run lint', 'npm run test:server', 'npm audit', 'gitleaks', 'semgrep']) assert.ok(ci.includes(step), step);
    assert.ok(ORIGIN);
  });
});
