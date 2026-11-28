import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { createHash } from 'node:crypto';
import { hash as bcryptHash } from '@node-rs/bcrypt';
import { getToken } from '@auth/core/jwt';
import { SESSION_COOKIE } from '@/auth.config';
import { POST as login } from '@/app/api/auth/login/route';
import { GET as sessionRoute } from '@/app/api/auth/session/route';
import { POST as signout } from '@/app/api/auth/signout/route';
import { GET as me } from '@/app/api/me/route';
import { POST as setup } from '@/app/api/setup/route';
import { GET as setupStatus } from '@/app/api/setup/status/route';
import { AuditLog } from '@/models/AuditLog';
import { AuthSession } from '@/models/AuthSession';
import { StoreSettingsModel } from '@/models/StoreSettings';
import { SystemFlag } from '@/models/SystemFlag';
import { User } from '@/models/User';
import { apiRoute } from './api-route';
import { writeAudit } from './audit';
import { resetEnvCache } from './env';
import { authorizeCredentials, TooManyAttempts } from './login';
import { hashPassword, needsRehash, verifyPassword } from './password';
import { LOCKOUT_MS } from './policy';
import { hit } from './rate-limit';
import { startTestDb } from './test/mongo';
import { ORIGIN, read, request } from './test/requests';

/*
 * B1 security core, the phase's definition of done (docs/backend/security.md §14): login
 * failures look the same, throttles and locks, sessions re-validated on every request, permission
 * denials audited, CSRF, append-only audit log, one-time setup. Real Auth.js cookies throughout.
 */

const PASSWORD = 'Ivory-Lace-2026';
const SETUP_TOKEN = 'test-setup-token-0123456789-abcdefghij';

let db: Awaited<ReturnType<typeof startTestDb>>;
before(async () => {
  process.env.AUTH_SECRET = 'test-auth-secret-0123456789-abcdefghijklmnop';
  db = await startTestDb();
});
after(async () => db.stop());
beforeEach(async () => {
  await db.reset();
  process.env.SETUP_TOKEN = SETUP_TOKEN;
  resetEnvCache();
});

async function makeUser(over: { email?: string; role?: 'admin' | 'staff'; status?: 'active' | 'invited' | 'deactivated'; passwordHash?: string | null } = {}) {
  const u = await User.create({
    name: 'Priya Sharma',
    email: over.email ?? 'staff@bridalvault.test',
    role: over.role ?? 'staff',
    status: over.status ?? 'active',
    passwordHash: over.passwordHash === undefined ? await hashPassword(PASSWORD) : over.passwordHash,
    passwordChangedAt: new Date(),
  });
  return String(u._id);
}

const loginReq = (email: string, password: string, headers: Record<string, string> = {}) => request('/api/auth/login', { method: 'POST', body: { email, password }, headers });

/** Signs in through the real route and returns the `name=value` cookie pair. */
async function signIn(email = 'staff@bridalvault.test') {
  const res = await login(loginReq(email, PASSWORD));
  assert.equal(res.status, 200, 'sign-in should succeed');
  const set = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  assert.ok(set, 'sets the session cookie');
  return set.split(';')[0]!;
}

const withCookie = (cookie: string, path = '/api/me') => request(path, { headers: { cookie } });

describe('login', () => {
  test('a good sign-in sets an httpOnly Lax cookie holding only uid, role and sid; the response never shows sid', async () => {
    const id = await makeUser();
    const res = await login(loginReq('Staff@BridalVault.test', PASSWORD));
    const r = await read(res.clone());
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.body.session.user).sort(), ['email', 'id', 'mustChangePassword', 'name', 'role']);
    assert.equal(r.body.session.user.id, id);
    assert.ok(!JSON.stringify(r.body).includes('sid'));
    const set = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
    assert.match(set, /HttpOnly/);
    assert.match(set, /SameSite=Lax/);
    assert.ok(!set.includes('bridalvault'), 'no email in the cookie');
    const token = await getToken({ req: { headers: new Headers({ cookie: set.split(';')[0]! }) }, secret: process.env.AUTH_SECRET!, cookieName: SESSION_COOKIE, salt: SESSION_COOKIE });
    assert.deepEqual(Object.keys(token!).filter((k) => !['iat', 'exp', 'jti'].includes(k)).sort(), ['role', 'sid', 'sub']);
    // Only the sid's hash is stored.
    const stored = await AuthSession.findOne({ userId: id }).lean();
    assert.ok(stored && stored.tokenHash !== token!.sid && stored.tokenHash.length === 64);
    assert.ok(await AuditLog.exists({ action: 'user.login', outcome: 'success', entityId: id }));
  });

  test('unknown email and wrong password get the same response, with similar timing', async () => {
    await makeUser();
    const unknown = await read(await login(loginReq('nobody@bridalvault.test', PASSWORD)));
    const wrong = await read(await login(loginReq('staff@bridalvault.test', 'Wrong-Password-99')));
    assert.equal(unknown.status, 401);
    assert.equal(wrong.status, unknown.status);
    assert.deepEqual(wrong.body, unknown.body);
    assert.equal(unknown.body.error.code, 'INVALID_CREDENTIALS');
    assert.equal(wrong.headers.get('set-cookie'), null);

    // Timing: medians of the two paths within 2x (each does one bcrypt verify).
    const time = async (email: string, password: string, minute: number) => {
      const start = performance.now();
      await authorizeCredentials({ email, password }, { ip: '203.0.113.7', now: new Date(Date.UTC(2026, 10, 17, 10, minute * 16)) });
      return performance.now() - start;
    };
    const a: number[] = [];
    const b: number[] = [];
    for (let i = 0; i < 5; i++) {
      a.push(await time('nobody@bridalvault.test', 'Wrong-Password-99', i));
      b.push(await time('staff@bridalvault.test', 'Wrong-Password-99', i));
    }
    const median = (xs: number[]) => [...xs].sort((x, y) => x - y)[2]!;
    const ratio = median(a) / median(b);
    assert.ok(ratio > 0.5 && ratio < 2, `unknown ${median(a).toFixed(1)} ms vs wrong ${median(b).toFixed(1)} ms`);
  });

  test('an invited or deactivated account gets the same generic failure, even with the right password', async () => {
    await makeUser({ email: 'invited@bridalvault.test', status: 'invited', passwordHash: null });
    await makeUser({ email: 'former@bridalvault.test', status: 'deactivated' });
    const unknown = await read(await login(loginReq('nobody@bridalvault.test', PASSWORD)));
    for (const email of ['invited@bridalvault.test', 'former@bridalvault.test']) {
      const r = await read(await login(loginReq(email, PASSWORD)));
      assert.deepEqual([r.status, r.body], [unknown.status, unknown.body], email);
    }
  });

  test('the 6th attempt for one email in 15 minutes is throttled, even with the right password', async () => {
    await makeUser();
    for (let i = 0; i < 5; i++) assert.equal((await login(loginReq('staff@bridalvault.test', `Wrong-Password-${i}`))).status, 401);
    const r = await read(await login(loginReq('staff@bridalvault.test', PASSWORD)));
    assert.equal(r.status, 429);
    assert.equal(r.body.error.code, 'RATE_LIMITED');
    assert.ok(Number(r.headers.get('retry-after')) > 0);
    assert.ok(await AuditLog.exists({ action: 'user.login', outcome: 'denied', reason: 'email_rate_limited' }));
    // Another email is unaffected.
    await makeUser({ email: 'owner@bridalvault.test', role: 'admin' });
    assert.equal((await login(loginReq('owner@bridalvault.test', PASSWORD))).status, 200);
  });

  test('30 attempts per IP per 15 minutes, across emails', async () => {
    for (let i = 0; i < 30; i++) await hit({ name: 'login:ip', limit: 30, windowSec: 900 }, 'unknown');
    const r = await read(await login(loginReq('anyone@bridalvault.test', PASSWORD)));
    assert.equal(r.status, 429);
  });

  test('10 consecutive wrong passwords lock the account for 30 minutes', async () => {
    const id = await makeUser();
    const t0 = Date.UTC(2026, 10, 17, 9, 0);
    const at = (min: number) => ({ ip: '203.0.113.7', now: new Date(t0 + min * 60_000) });
    // Five per window keeps under the email throttle; 10 failures in two windows.
    for (let i = 0; i < 10; i++) assert.equal(await authorizeCredentials({ email: 'staff@bridalvault.test', password: `Wrong-${i}-password` }, at(i < 5 ? i : 16 + i)), null);
    const locked = await User.findById(id).lean();
    assert.ok(locked!.lockedUntil && locked!.lockedUntil.getTime() === t0 + 25 * 60_000 + LOCKOUT_MS);
    assert.equal(locked!.failedLoginCount, 0);
    assert.ok(await AuditLog.exists({ action: 'user.login.locked', entityId: id }));
    // The right password is refused while locked…
    await assert.rejects(authorizeCredentials({ email: 'staff@bridalvault.test', password: PASSWORD }, at(40)), (e) => e instanceof TooManyAttempts && e.retryAfterSec > 0);
    // …and accepted once the lock ends, which also resets the counters.
    const ok = await authorizeCredentials({ email: 'staff@bridalvault.test', password: PASSWORD }, at(60));
    assert.equal(ok?.id, id);
    const after = await User.findById(id).lean();
    assert.equal(after!.lockedUntil, null);
  });

  test('a locked account answers 429 through the route', async () => {
    await makeUser();
    await User.updateOne({ email: 'staff@bridalvault.test' }, { $set: { lockedUntil: new Date(Date.now() + LOCKOUT_MS) } });
    const r = await read(await login(loginReq('staff@bridalvault.test', PASSWORD)));
    assert.equal(r.status, 429);
    assert.equal(r.body.error.code, 'RATE_LIMITED');
  });

  test('an old-parameter hash is upgraded after a good sign-in', async () => {
    // No pepper in this suite: the pre-hash is base64 sha256 of the NFKC password (password.ts).
    const weak = await bcryptHash(createHash('sha256').update(PASSWORD.normalize('NFKC')).digest('base64'), { cost: 10 });
    const id = await makeUser({ passwordHash: weak });
    assert.ok(needsRehash(weak));
    await signIn();
    const u = await User.findById(id).select('+passwordHash').lean();
    assert.ok(!needsRehash(u!.passwordHash!));
    assert.ok(await verifyPassword(u!.passwordHash!, PASSWORD));
  });

  test('passwords are NFKC-normalised', async () => {
    const h = await hashPassword('ﬁnal-ivory-lace');
    assert.ok(await verifyPassword(h, 'final-ivory-lace'));
    assert.equal(needsRehash('$2b$10$abcdefghijklmnopqrstuv'), true);
  });

  test('argon2id hashes from before D-368 never sign in, and never crash', async () => {
    const argon = '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo0MTIzNDU';
    for (const passwordHash of [argon, `p1:${argon}`]) {
      await User.deleteMany({});
      await makeUser({ passwordHash });
      const r = await read(await login(loginReq('staff@bridalvault.test', PASSWORD)));
      assert.equal(r.status, 401);
      assert.equal(r.body.error.code, 'INVALID_CREDENTIALS');
      assert.equal(await verifyPassword(passwordHash, PASSWORD), false);
      assert.ok(needsRehash(passwordHash));
    }
  });

  test('every byte of a long password counts: no bcrypt truncation at 72 bytes', async () => {
    const long = `${'Ivory-Lace-2026!'.repeat(5)}A`; // 81 characters
    const sameFirst72 = `${'Ivory-Lace-2026!'.repeat(5)}B`;
    const h = await hashPassword(long);
    assert.ok(await verifyPassword(h, long));
    assert.equal(await verifyPassword(h, sameFirst72), false);
    const wide = '💍'.repeat(48) + 'Aa1!'.repeat(8); // PASSWORD_MAX: 128 UTF-16 code units, 224 UTF-8 bytes
    const w = await hashPassword(wide);
    assert.ok(await verifyPassword(w, wide));
    assert.equal(await verifyPassword(w, wide.slice(0, -1) + '?'), false);
  });
});

describe('sessions are re-checked on every request', () => {
  test('a valid session reaches GET /api/me with the role from the database', async () => {
    await makeUser();
    const cookie = await signIn();
    const r = await read(await me(withCookie(cookie)));
    assert.equal(r.status, 200);
    assert.equal(r.body.role, 'staff');
    assert.ok(r.body.permissions.includes('orders:create'));
    assert.ok(!r.body.permissions.includes('users:manage'));
  });

  test('a role change in the database wins over the role in the cookie', async () => {
    const id = await makeUser();
    const cookie = await signIn();
    await User.updateOne({ _id: id }, { $set: { role: 'admin' } });
    assert.equal((await read(await me(withCookie(cookie)))).body.role, 'admin');
  });

  test('a disabled user is rejected on the next request', async () => {
    const id = await makeUser();
    const cookie = await signIn();
    await User.updateOne({ _id: id }, { $set: { status: 'deactivated' } });
    const r = await read(await me(withCookie(cookie)));
    assert.equal(r.status, 401);
    assert.equal(r.body.error.code, 'UNAUTHENTICATED');
    assert.equal((await AuthSession.findOne({ userId: id }).lean())!.revokedReason, 'user_inactive');
  });

  test('a bumped sessionVersion signs out everywhere', async () => {
    const id = await makeUser();
    const one = await signIn();
    const two = await signIn();
    await User.updateOne({ _id: id }, { $inc: { sessionVersion: 1 } });
    assert.equal((await me(withCookie(one))).status, 401);
    assert.equal((await me(withCookie(two))).status, 401);
  });

  test('sign-out revokes the session and audits it; the old cookie is then refused', async () => {
    const id = await makeUser();
    const cookie = await signIn();
    const res = await signout(request('/api/auth/signout', { method: 'POST', headers: { cookie } }));
    assert.equal(res.status, 204);
    assert.ok(res.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=;`) || /Max-Age=0|Expires=Thu, 01 Jan 1970/.test(c)), 'clears the cookie');
    const stored = await AuthSession.findOne({ userId: id }).lean();
    assert.equal(stored!.revokedReason, 'signout');
    assert.ok(await AuditLog.exists({ action: 'session.revoke', entityId: String(stored!._id), reason: 'signout' }));
    assert.equal((await me(withCookie(cookie))).status, 401);
  });

  test('a revoked session is rejected even though its cookie is still valid', async () => {
    const id = await makeUser();
    const cookie = await signIn();
    await AuthSession.updateOne({ userId: id }, { $set: { revokedAt: new Date(), revokedReason: 'admin' } });
    assert.equal((await me(withCookie(cookie))).status, 401);
  });

  test('an idle session is revoked after 30 minutes, Staff and Admin alike (B8, D-360)', async () => {
    const staffId = await makeUser();
    const staffCookie = await signIn();
    await AuthSession.updateOne({ userId: staffId }, { $set: { lastSeenAt: new Date(Date.now() - 29 * 60_000) } });
    assert.equal((await me(withCookie(staffCookie))).status, 200);
    await AuthSession.updateOne({ userId: staffId }, { $set: { lastSeenAt: new Date(Date.now() - 31 * 60_000) } });
    assert.equal((await me(withCookie(staffCookie))).status, 401);
    assert.equal((await AuthSession.findOne({ userId: staffId }).lean())!.revokedReason, 'idle');
    assert.ok(await AuditLog.exists({ action: 'session.revoke', reason: 'idle', actorId: staffId }));

    const adminId = await makeUser({ email: 'owner@bridalvault.test', role: 'admin' });
    const adminCookie = await signIn('owner@bridalvault.test');
    await AuthSession.updateOne({ userId: adminId }, { $set: { lastSeenAt: new Date(Date.now() - 31 * 60_000) } });
    assert.equal((await me(withCookie(adminCookie))).status, 401);
  });

  test('the session poll doesn’t count as activity; a real request does, at most once a minute', async () => {
    const id = await makeUser();
    const cookie = await signIn();
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000);
    await AuthSession.updateOne({ userId: id }, { $set: { lastSeenAt: fiveMinAgo } });
    const polled = await read(await sessionRoute(withCookie(cookie, '/api/auth/session')));
    assert.equal(polled.status, 200);
    assert.equal(polled.body.user.id, id);
    assert.equal((await AuthSession.findOne({ userId: id }).lean())!.lastSeenAt.getTime(), fiveMinAgo.getTime());
    await me(withCookie(cookie));
    const touched = (await AuthSession.findOne({ userId: id }).lean())!.lastSeenAt.getTime();
    assert.ok(touched > fiveMinAgo.getTime());
    await me(withCookie(cookie));
    assert.equal((await AuthSession.findOne({ userId: id }).lean())!.lastSeenAt.getTime(), touched, 'throttled to once a minute');
  });

  test('no cookie, a garbage cookie, or an expired session reads as signed out', async () => {
    assert.equal((await sessionRoute(request('/api/auth/session'))).status, 204);
    assert.equal((await me(withCookie(`${SESSION_COOKIE}=not-a-jwt`))).status, 401);
    const id = await makeUser();
    const cookie = await signIn();
    await AuthSession.updateOne({ userId: id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await me(withCookie(cookie))).status, 401);
  });
});

describe('permissions', () => {
  test('Staff get 403 on an Admin permission, and the denial is audited', async () => {
    const id = await makeUser();
    const cookie = await signIn();
    const adminOnly = apiRoute({ permission: 'users:manage', auth: 'session' }, async () => ({ ok: true }));
    const r = await read(await adminOnly(withCookie(cookie, '/api/users')));
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, 'FORBIDDEN');
    const row = await AuditLog.findOne({ action: 'access.denied' }).lean();
    assert.equal(row?.outcome, 'denied');
    assert.equal(String(row?.actorId), id);
    assert.equal(row?.actorRole, 'staff');
    assert.equal(row?.entityId, 'users:manage');
  });
});

describe('CSRF', () => {
  test('a cross-origin POST is rejected before any work', async () => {
    await makeUser();
    const evil = await read(await login(request('/api/auth/login', { method: 'POST', body: { email: 'staff@bridalvault.test', password: PASSWORD }, origin: 'https://evil.example' })));
    assert.equal(evil.status, 403);
    assert.equal(evil.body.error.details.reason, 'origin');
    const noOrigin = await login(request('/api/auth/login', { method: 'POST', body: { email: 'staff@bridalvault.test', password: PASSWORD }, origin: null }));
    assert.equal(noOrigin.status, 403);
    const crossSite = await login(loginReq('staff@bridalvault.test', PASSWORD, { 'sec-fetch-site': 'cross-site' }));
    assert.equal(crossSite.status, 403);
    assert.equal(await AuthSession.countDocuments(), 0);
    // The browser's own same-origin request passes.
    assert.equal((await login(loginReq('staff@bridalvault.test', PASSWORD, { 'sec-fetch-site': 'same-origin' }))).status, 200);
  });

  test('in production only APP_URL is a valid Origin', async (t) => {
    const saved = { ...process.env };
    Object.assign(process.env, {
      NODE_ENV: 'production',
      // B8: production URIs must ask for TLS and SCRAM-SHA-256 (the cached test connection is reused).
      MONGODB_URI: `${saved.MONGODB_URI}&tls=true&authMechanism=SCRAM-SHA-256`,
      APP_URL: 'https://pos.example.com',
      DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
      HASH_PEPPER: 'p'.repeat(40),
      CRON_SECRET: 'c'.repeat(40),
      RESEND_API_KEY: 're_test',
      EMAIL_FROM_DOMAIN: 'mail.example.com',
      CLOUDINARY_CLOUD_NAME: 'tbv-test',
      CLOUDINARY_API_KEY: '123456789012345',
      CLOUDINARY_API_SECRET: 's'.repeat(27),
    });
    resetEnvCache();
    t.after(() => {
      for (const k of ['APP_URL', 'DATA_ENCRYPTION_KEY', 'HASH_PEPPER', 'CRON_SECRET', 'RESEND_API_KEY', 'EMAIL_FROM_DOMAIN', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']) delete process.env[k];
      (process.env as Record<string, string>).NODE_ENV = saved.NODE_ENV!;
      process.env.MONGODB_URI = saved.MONGODB_URI;
      resetEnvCache();
    });
    const route = apiRoute({ permission: 'public', auth: 'public' }, async () => ({ ok: true }));
    // The request arrived on localhost, but the app's origin is APP_URL.
    assert.equal((await route(request('/api/x', { method: 'POST', origin: ORIGIN }))).status, 403);
    assert.equal((await route(request('/api/x', { method: 'POST', origin: 'https://pos.example.com' }))).status, 200);
  });

  test('bodies must be JSON, and prototype keys are dropped', async () => {
    const route = apiRoute({ permission: 'public', auth: 'public' }, async ({ req }) => ({ ok: Boolean(req) }));
    const form = await route(new Request(`${ORIGIN}/api/x`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' }, body: 'a=1' }));
    assert.equal(form.status, 415);
    let seen: unknown;
    const echo = apiRoute({ permission: 'public', auth: 'public', body: (await import('zod')).z.looseObject({}) }, async ({ body }) => {
      seen = body;
      return { ok: true };
    });
    await echo(request('/api/x', { method: 'POST', body: '{"__proto__":{"admin":true},"a":1}' }));
    assert.equal(({} as Record<string, unknown>).admin, undefined);
    assert.ok(!Object.hasOwn(seen as object, '__proto__'));
  });
});

describe('audit log', () => {
  test('refuses every update and delete path, but accepts new rows', async () => {
    await writeAudit({ type: 'anonymous' }, { action: 'user.login', entity: 'user', outcome: 'failure' }, { critical: true });
    const row = (await AuditLog.findOne())!;
    const id = row._id;
    const attempts: [string, () => Promise<unknown>][] = [
      ['updateOne', () => AuditLog.updateOne({ _id: id }, { $set: { outcome: 'success' } })],
      ['updateMany', () => AuditLog.updateMany({}, { $set: { outcome: 'success' } })],
      ['findByIdAndUpdate', () => AuditLog.findByIdAndUpdate(id, { $set: { outcome: 'success' } })],
      ['replaceOne', () => AuditLog.replaceOne({ _id: id }, { at: new Date(), action: 'x', entity: 'x', actorType: 'system', outcome: 'success' })],
      ['deleteOne', () => AuditLog.deleteOne({ _id: id })],
      ['deleteMany', () => AuditLog.deleteMany({})],
      ['findByIdAndDelete', () => AuditLog.findByIdAndDelete(id)],
      ['doc.save', () => Object.assign(row, { outcome: 'success' }).save()],
      ['doc.deleteOne', () => row.deleteOne()],
      ['doc.updateOne', () => row.updateOne({ $set: { outcome: 'success' } })],
      ['bulkWrite', () => AuditLog.bulkWrite([{ deleteOne: { filter: { _id: id } } }])],
    ];
    for (const [name, op] of attempts) await assert.rejects(op(), /append-only/, name);
    assert.equal(await AuditLog.countDocuments(), 1);
    assert.equal((await AuditLog.findById(id).lean())!.outcome, 'failure');
    await AuditLog.bulkWrite([{ insertOne: { document: { at: new Date(), action: 'x', entity: 'x', actorType: 'system', outcome: 'success' } } }]);
    assert.equal(await AuditLog.countDocuments(), 2);
  });

  test('secret-looking keys are scrubbed from meta and before/after', async () => {
    await writeAudit(
      { type: 'anonymous' },
      { action: 'x', entity: 'x', meta: { password: 'p', apiKey: 'k', resetToken: 't', mfaCode: '123456', exitPinHash: 'h', emailKey: 'ok', shipping: 'ok' }, after: { nested: { sessionToken: 't' } } },
      { critical: true }
    );
    const row = (await AuditLog.findOne().lean())!;
    const text = JSON.stringify(row);
    for (const secret of ['"p"', '"k"', '"t"', '123456', '"h"']) assert.ok(!text.includes(secret), secret);
    assert.equal((row.meta as Record<string, unknown>).emailKey, 'ok');
    assert.equal((row.meta as Record<string, unknown>).shipping, 'ok');
  });

  test('raw IPs are never stored', async () => {
    await writeAudit({ type: 'anonymous' }, { action: 'x', entity: 'x' }, { ip: '203.0.113.7', critical: true });
    const row = (await AuditLog.findOne().lean())!;
    assert.ok(row.ipHash && !JSON.stringify(row).includes('203.0.113.7'));
  });
});

describe('user model', () => {
  test('secrets are select:false and stripped from JSON; unknown fields throw', async () => {
    await makeUser();
    const plain = await User.findOne().lean();
    assert.equal(plain!.passwordHash, undefined);
    const withHash = await User.findOne().select('+passwordHash');
    assert.ok(withHash!.passwordHash);
    assert.equal(JSON.parse(JSON.stringify(withHash)).passwordHash, undefined);
    await assert.rejects(User.create({ name: 'X', email: 'x@bridalvault.test', role: 'staff', isSuperuser: true }));
  });
});

describe('first-admin setup', () => {
  const body = (email: string) => ({ setupToken: SETUP_TOKEN, storeName: 'The Bridal Vault', name: 'Meera Krishnan', email, password: PASSWORD, confirm: PASSWORD });

  test('succeeds exactly once, even with parallel requests', async () => {
    assert.deepEqual((await read(await setupStatus(request('/api/setup/status')))).body, { needsSetup: true });
    const results = await Promise.all([1, 2, 3, 4, 5].map((i) => setup(request('/api/setup', { method: 'POST', body: body(`owner${i}@bridalvault.test`) })).then(read)));
    assert.equal(results.filter((r) => r.status === 200).length, 1, JSON.stringify(results.map((r) => r.status)));
    for (const r of results.filter((x) => x.status !== 200)) assert.equal(r.body.error.code, 'SETUP_NOT_AVAILABLE');
    assert.equal(await User.countDocuments({ role: 'admin' }), 1);
    assert.equal(await SystemFlag.countDocuments({ _id: 'bootstrap' }), 1);
    assert.equal(await AuditLog.countDocuments({ action: 'setup', outcome: 'success' }), 1);
    assert.equal((await StoreSettingsModel.findById('store').lean())!.storeName, 'The Bridal Vault');
    assert.deepEqual((await read(await setupStatus(request('/api/setup/status')))).body, { needsSetup: false });
    // The new Admin can sign in.
    const admin = await User.findOne({ role: 'admin' }).lean();
    assert.equal((await login(loginReq(admin!.email, PASSWORD))).status, 200);
  });

  test('a wrong token is refused (and audited); no SETUP_TOKEN means no setup', async () => {
    const wrong = await read(await setup(request('/api/setup', { method: 'POST', body: { ...body('owner@bridalvault.test'), setupToken: 'x'.repeat(40) } })));
    assert.equal(wrong.status, 403);
    assert.equal(wrong.body.error.code, 'SETUP_TOKEN_INVALID');
    assert.ok(await AuditLog.exists({ action: 'setup', outcome: 'failure' }));
    assert.equal(await SystemFlag.countDocuments(), 0);

    delete process.env.SETUP_TOKEN;
    resetEnvCache();
    const off = await read(await setup(request('/api/setup', { method: 'POST', body: body('owner@bridalvault.test') })));
    assert.equal(off.status, 404);
    assert.equal(off.body.error.code, 'SETUP_NOT_AVAILABLE');
  });

  test('a failure inside setup rolls the bootstrap flag back', async () => {
    await makeUser({ email: 'owner@bridalvault.test' }); // a staff row already holds the email
    const r = await read(await setup(request('/api/setup', { method: 'POST', body: body('owner@bridalvault.test') })));
    assert.equal(r.body.error.code, 'DUPLICATE_EMAIL');
    assert.equal(await SystemFlag.countDocuments(), 0);
    assert.equal((await setup(request('/api/setup', { method: 'POST', body: body('meera@bridalvault.test') }))).status, 200);
  });

  test('setup is limited to 5 per hour per IP', async () => {
    for (let i = 0; i < 5; i++) await setup(request('/api/setup', { method: 'POST', body: { ...body('owner@bridalvault.test'), setupToken: 'y'.repeat(40) } }));
    assert.equal((await setup(request('/api/setup', { method: 'POST', body: body('owner@bridalvault.test') }))).status, 429);
  });
});
