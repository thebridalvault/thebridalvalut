import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import { SESSION_COOKIE } from '@/auth.config';
import { POST as accessRequest } from '@/app/api/access-requests/route';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as passwordChange } from '@/app/api/auth/password/change/route';
import { GET as sessionRoute } from '@/app/api/auth/session/route';
import { POST as stepUpRoute } from '@/app/api/auth/step-up/route';
import { POST as acceptRoute } from '@/app/api/invites/[token]/accept/route';
import { GET as inviteGet } from '@/app/api/invites/[token]/route';
import { DELETE as sessionDelete } from '@/app/api/me/sessions/[sid]/route';
import { POST as revokeOthers } from '@/app/api/me/sessions/revoke-others/route';
import { GET as sessionsGet } from '@/app/api/me/sessions/route';
import { POST as forgot } from '@/app/api/password-reset/route';
import { GET as settingsPos } from '@/app/api/settings/pos/route';
import { GET as settingsPublic } from '@/app/api/settings/public/route';
import { GET as settingsGet, PATCH as settingsPatch } from '@/app/api/settings/route';
import { DELETE as inviteDelete, POST as inviteSend } from '@/app/api/users/[id]/invite/route';
import { DELETE as userDelete, PATCH as userPatch } from '@/app/api/users/[id]/route';
import { POST as userSignOut } from '@/app/api/users/[id]/sign-out/route';
import { POST as userUnlock } from '@/app/api/users/[id]/unlock/route';
import { GET as directoryGet } from '@/app/api/users/directory/route';
import { GET as usersGet, POST as usersPost } from '@/app/api/users/route';
import { AuditLog } from '@/models/AuditLog';
import { AuthSession } from '@/models/AuthSession';
import { Order } from '@/models/Order';
import { StoreSettingsModel } from '@/models/StoreSettings';
import { User } from '@/models/User';
import { setPwnedFetch } from './breached';
import { setEmailTransport, type OutgoingEmail } from './email';
import { resetEnvCache } from './env';
import { hashPassword } from './password';
import { RESET_TOKEN_TTL_MS } from './policy';
import { invalidateStoreSettings } from './settings';
import { startTestDb } from './test/mongo';
import { read, request } from './test/requests';
import { setWhatsAppTransport, type OutgoingWhatsApp } from './whatsapp';

/*
 * B2 definition of done (docs/backend/security.md §22): a permission matrix over every B2
 * endpoint (401 signed out, 403 wrong role, success for the right role), single-use and
 * expiring invite/reset tokens, the first-sign-in password change (D-343), step-up, last-admin
 * rules, settings rules, password change, devices, breached passwords. Real Auth.js cookies throughout.
 */

const PASSWORD = 'Ivory-Lace-2026';
const NEW_PASSWORD = 'Velvet-Train-Sunrise-88';

let db: Awaited<ReturnType<typeof startTestDb>>;
const outbox: OutgoingEmail[] = [];

before(async () => {
  process.env.AUTH_SECRET = 'test-auth-secret-0123456789-abcdefghijklmnop';
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  db = await startTestDb();
  setEmailTransport(async (m) => {
    outbox.push(m);
    return { id: `test-${outbox.length}` };
  });
});
after(async () => {
  setEmailTransport(null);
  setPwnedFetch(undefined);
  await db.stop();
});
beforeEach(async () => {
  await db.reset();
  outbox.length = 0;
  setPwnedFetch(undefined);
  invalidateStoreSettings();
  resetEnvCache();
});

type Role = 'admin' | 'staff';

/** `firstLogin`: the password was set for them (like the seed) and never changed, so the first sign-in must change it (D-343). */
async function makeUser(email: string, role: Role = 'staff', over: { status?: 'active' | 'invited' | 'deactivated'; firstLogin?: boolean } = {}) {
  const invited = over.status === 'invited';
  const u = await User.create({
    name: role === 'admin' ? 'Meera Krishnan' : 'Priya Sharma',
    email,
    role,
    status: over.status ?? 'active',
    passwordHash: invited ? null : await hashPassword(PASSWORD),
    ...(invited || over.firstLogin ? {} : { passwordChangedAt: new Date() }),
  });
  return { id: String(u._id), email };
}

const cookieOf = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0];

async function signIn(email: string, password = PASSWORD, ua?: string) {
  const res = await login(request('/api/auth/login', { method: 'POST', body: { email, password }, headers: ua ? { 'user-agent': ua } : {} }));
  const r = await read(res.clone());
  assert.equal(r.status, 200, `sign-in for ${email}: ${JSON.stringify(r.body)}`);
  return cookieOf(res)!;
}

type Handler = (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;

function call(handler: Handler, path: string, opts: { method?: string; cookie?: string; body?: unknown; params?: Record<string, string> } = {}) {
  const req = request(path, { method: opts.method ?? 'GET', body: opts.body, headers: opts.cookie ? { cookie: opts.cookie } : {} });
  return handler(req, { params: Promise.resolve(opts.params ?? {}) }).then(read);
}

async function stepUp(cookie: string) {
  const r = await call(stepUpRoute, '/api/auth/step-up', { method: 'POST', cookie, body: { password: PASSWORD } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
}

const tokenFrom = (url: string) => url.split('/').pop()!;

describe('permission matrix: every B2 endpoint', () => {
  test('401 signed out, 403 for the wrong role (and for a first sign-in that hasn’t changed its password), success for the right role', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    await makeUser('staff@bridalvault.test');
    const target = await makeUser('target@bridalvault.test');
    const leaving = await makeUser('leaving@bridalvault.test');
    await makeUser('first@bridalvault.test', 'admin', { firstLogin: true });
    const adminCookie = await signIn(admin.email);
    const staffCookie = await signIn('staff@bridalvault.test');
    const staffOther = await signIn('staff@bridalvault.test');
    const firstCookie = await signIn('first@bridalvault.test');
    const otherSid = String((await AuthSession.findOne({ userId: (await User.findOne({ email: 'staff@bridalvault.test' }))!._id }).sort({ createdAt: -1 }).lean())!._id);

    type Row = { name: string; handler: Handler; method: string; path: string; params?: Record<string, string>; body?: () => unknown; who: 'public' | 'self' | 'staff' | 'admin'; prep?: () => Promise<void>; ok?: number; asAdmin?: boolean };
    let inviteToken = '';
    const rows: Row[] = [
      { name: 'GET /api/users', handler: usersGet, method: 'GET', path: '/api/users', who: 'admin' },
      {
        name: 'POST /api/users',
        handler: usersPost,
        method: 'POST',
        path: '/api/users',
        body: () => ({ name: 'Kavya Reddy', email: 'kavya@bridalvault.test', phone: '+91 98201 23456', role: 'staff' }),
        who: 'admin',
        ok: 201,
      },
      { name: 'GET /api/users/directory', handler: directoryGet, method: 'GET', path: '/api/users/directory', who: 'staff' },
      { name: 'PATCH /api/users/[id]', handler: userPatch, method: 'PATCH', path: `/api/users/${target.id}`, params: { id: target.id }, body: () => ({ role: 'staff', name: 'Target Person' }), who: 'admin', prep: () => stepUp(adminCookie) },
      { name: 'DELETE /api/users/[id]', handler: userDelete, method: 'DELETE', path: `/api/users/${leaving.id}`, params: { id: leaving.id }, who: 'admin', ok: 204 },
      { name: 'POST /api/users/[id]/invite', handler: inviteSend, method: 'POST', path: `/api/users/${target.id}/invite`, params: { id: target.id }, body: () => ({ purpose: 'reset' }), who: 'admin' },
      { name: 'DELETE /api/users/[id]/invite', handler: inviteDelete, method: 'DELETE', path: `/api/users/${target.id}/invite`, params: { id: target.id }, who: 'admin', ok: 204 },
      { name: 'POST /api/users/[id]/unlock', handler: userUnlock, method: 'POST', path: `/api/users/${target.id}/unlock`, params: { id: target.id }, who: 'admin' },
      { name: 'POST /api/users/[id]/sign-out', handler: userSignOut, method: 'POST', path: `/api/users/${target.id}/sign-out`, params: { id: target.id }, who: 'admin' },
      { name: 'GET /api/settings', handler: settingsGet, method: 'GET', path: '/api/settings', who: 'admin' },
      { name: 'PATCH /api/settings', handler: settingsPatch, method: 'PATCH', path: '/api/settings', body: () => ({ version: 1, storeName: 'The Bridal Vault Bandra' }), who: 'admin' },
      { name: 'GET /api/settings/pos', handler: settingsPos, method: 'GET', path: '/api/settings/pos', who: 'staff' },
      { name: 'GET /api/me/sessions', handler: sessionsGet, method: 'GET', path: '/api/me/sessions', who: 'self' },
      { name: 'DELETE /api/me/sessions/[sid]', handler: sessionDelete, method: 'DELETE', path: `/api/me/sessions/${otherSid}`, params: { sid: otherSid }, who: 'self', ok: 204 },
      { name: 'POST /api/me/sessions/revoke-others', handler: revokeOthers, method: 'POST', path: '/api/me/sessions/revoke-others', who: 'self' },
      { name: 'POST /api/auth/step-up', handler: stepUpRoute, method: 'POST', path: '/api/auth/step-up', body: () => ({ password: PASSWORD }), who: 'self' },
      { name: 'POST /api/auth/password/change', handler: passwordChange, method: 'POST', path: '/api/auth/password/change', body: () => ({ currentPassword: PASSWORD, password: NEW_PASSWORD, confirm: NEW_PASSWORD }), who: 'self', ok: 204 },
      { name: 'GET /api/settings/public', handler: settingsPublic, method: 'GET', path: '/api/settings/public', who: 'public' },
      { name: 'GET /api/invites/[token]', handler: inviteGet, method: 'GET', path: '/api/invites/TOKEN?purpose=invite', who: 'public' },
      { name: 'POST /api/invites/[token]/accept', handler: acceptRoute, method: 'POST', path: '/api/invites/TOKEN/accept', body: () => ({ purpose: 'invite', name: 'Kavya Reddy', password: NEW_PASSWORD, confirm: NEW_PASSWORD }), who: 'public' },
      { name: 'POST /api/password-reset', handler: forgot, method: 'POST', path: '/api/password-reset', body: () => ({ email: 'staff@bridalvault.test' }), who: 'public', ok: 202 },
      { name: 'POST /api/access-requests', handler: accessRequest, method: 'POST', path: '/api/access-requests', body: () => ({ name: 'Kavya Reddy', email: 'kavya@example.com' }), who: 'public', ok: 202 },
    ];

    for (const row of rows) {
      const go = (cookie?: string) => {
        const path = row.path.replace('TOKEN', inviteToken);
        const params = row.params ?? (row.path.includes('TOKEN') ? { token: inviteToken } : {});
        return call(row.handler, path, { method: row.method, cookie, body: row.body?.(), params });
      };
      if (row.who !== 'public') {
        const anon = await go();
        assert.equal(anon.status, 401, `${row.name} signed out`);
        assert.equal(anon.body.error.code, 'UNAUTHENTICATED');
      }
      if (row.who === 'admin') {
        const wrong = await go(staffCookie);
        assert.equal(wrong.status, 403, `${row.name} as Staff`);
        assert.equal(wrong.body.error.code, 'FORBIDDEN');
      }
      if (row.who === 'admin' || row.who === 'staff') {
        const gated = await go(firstCookie);
        assert.equal(gated.status, 403, `${row.name} before the first password change`);
        assert.equal(gated.body.error.code, 'PASSWORD_CHANGE_REQUIRED');
      }
      await row.prep?.();
      if (row.name === 'GET /api/invites/[token]') inviteToken = tokenFrom(outbox.find((m) => m.text.includes('/accept-invite/'))!.text.match(/\/accept-invite\/(\S+)/)![1]!);
      const right = await go(row.who === 'admin' || row.asAdmin ? adminCookie : row.who === 'public' ? undefined : staffCookie);
      assert.equal(right.status, row.ok ?? 200, `${row.name} as the right role: ${JSON.stringify(right.body)}`);
    }
    // A first sign-in still reaches its own account routes, so it can change the password.
    assert.equal((await call(sessionsGet, '/api/me/sessions', { cookie: firstCookie })).status, 200);
    // Every 403 on a permission was audited.
    assert.equal(await AuditLog.countDocuments({ action: 'access.denied' }), rows.filter((r) => r.who === 'admin').length);
  });
});

describe('invites', () => {
  test('an invite emails a link (never a password), the check masks the email, and the link works exactly once', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const cookie = await signIn(admin.email);
    const created = await call(usersPost, '/api/users', { method: 'POST', cookie, body: { name: 'Kavya Reddy', email: 'Kavya@BridalVault.test', phone: '+91 98201 23456', role: 'staff' } });
    assert.equal(created.status, 201);
    assert.equal(created.body.user.status, 'invited');
    assert.ok(created.body.user.invite.expiresAt);
    const token = tokenFrom(created.body.invite.url);
    assert.ok(token.length >= 43, 'a 256-bit token');
    const stored = await User.findOne({ email: 'kavya@bridalvault.test' }).select('+token').lean();
    assert.notEqual(stored!.token!.hash, token, 'only the hash is stored');
    assert.ok(Math.abs(stored!.token!.expiresAt.getTime() - Date.now() - 72 * 3_600_000) < 60_000, '72 hours');

    const mail = outbox.find((m) => m.to === 'kavya@bridalvault.test')!;
    assert.ok(mail.text.includes(`/accept-invite/${token}`));
    assert.ok(![PASSWORD, NEW_PASSWORD].some((pw) => mail.text.includes(pw) || mail.html.includes(pw)), 'no password in the email');

    const info = await call(inviteGet, `/api/invites/${token}?purpose=invite`, { params: { token } });
    assert.equal(info.status, 200);
    assert.equal(info.body.email, 'ka•••@bridalvault.test');
    assert.equal((await call(inviteGet, `/api/invites/${token}?purpose=reset`, { params: { token } })).body.error.code, 'INVITE_INVALID', 'wrong purpose');

    const body = { purpose: 'invite', name: 'Kavya R', password: NEW_PASSWORD, confirm: NEW_PASSWORD };
    const [a, b, c] = await Promise.all([1, 2, 3].map(() => call(acceptRoute, `/api/invites/${token}/accept`, { method: 'POST', body, params: { token } })));
    const statuses = [a, b, c].map((r) => r!.status).sort();
    assert.deepEqual(statuses, [200, 410, 410], 'exactly one parallel accept wins');
    assert.equal([a, b, c].find((r) => r!.status === 200)!.body.email, 'kavya@bridalvault.test');
    assert.equal((await call(inviteGet, `/api/invites/${token}?purpose=invite`, { params: { token } })).body.error.code, 'INVITE_USED');
    const user = await User.findOne({ email: 'kavya@bridalvault.test' }).lean();
    assert.equal(user!.status, 'active');
    await signIn('kavya@bridalvault.test', NEW_PASSWORD);
    assert.ok(await AuditLog.exists({ action: 'user.invite.accept', entityId: String(user!._id) }));
  });

  test('an expired invite answers INVITE_EXPIRED; resending rotates the link; revoking kills it', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const cookie = await signIn(admin.email);
    const created = await call(usersPost, '/api/users', { method: 'POST', cookie, body: { name: 'Kavya Reddy', email: 'kavya@bridalvault.test', phone: '+91 98201 23456', role: 'staff' } });
    const first = tokenFrom(created.body.invite.url);
    await User.updateOne({ email: 'kavya@bridalvault.test' }, { $set: { 'token.expiresAt': new Date(Date.now() - 1000) } });
    assert.equal((await call(inviteGet, `/api/invites/${first}?purpose=invite`, { params: { token: first } })).body.error.code, 'INVITE_EXPIRED');
    const accept = await call(acceptRoute, `/api/invites/${first}/accept`, { method: 'POST', params: { token: first }, body: { purpose: 'invite', name: 'K', password: NEW_PASSWORD, confirm: NEW_PASSWORD } });
    assert.equal(accept.status, 410);
    assert.equal(accept.body.error.code, 'INVITE_EXPIRED');

    const id = created.body.user.id;
    const again = await call(inviteSend, `/api/users/${id}/invite`, { method: 'POST', cookie, params: { id }, body: { purpose: 'invite' } });
    const second = tokenFrom(again.body.url);
    assert.notEqual(second, first);
    assert.equal((await call(inviteGet, `/api/invites/${first}?purpose=invite`, { params: { token: first } })).body.error.code, 'INVITE_INVALID', 'the old link stopped working');
    assert.equal((await call(inviteGet, `/api/invites/${second}?purpose=invite`, { params: { token: second } })).status, 200);
    assert.equal((await call(inviteDelete, `/api/users/${id}/invite`, { method: 'DELETE', cookie, params: { id } })).status, 204);
    assert.equal((await call(inviteGet, `/api/invites/${second}?purpose=invite`, { params: { token: second } })).body.error.code, 'INVITE_INVALID');
  });

  test('a duplicate email is refused', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const cookie = await signIn(admin.email);
    const r = await call(usersPost, '/api/users', { method: 'POST', cookie, body: { name: 'Again', email: 'OWNER@bridalvault.test', phone: '+91 98201 23456', role: 'staff' } });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'DUPLICATE_EMAIL');
  });
});

describe('access requests (D-344)', () => {
  const ask = (body: Record<string, unknown>) => call(accessRequest, '/api/access-requests', { method: 'POST', body });

  test('emails every active admin a link that opens the invite filled in; nothing is created', async () => {
    await makeUser('owner@bridalvault.test', 'admin');
    await makeUser('second@bridalvault.test', 'admin');
    await makeUser('gone@bridalvault.test', 'admin', { status: 'deactivated' });
    await makeUser('staff@bridalvault.test');
    const r = await ask({ name: 'Kavya Reddy', email: 'Kavya@Example.com', message: 'I start on Monday.' });
    assert.equal(r.status, 202);
    assert.deepEqual(r.body, { sent: true });
    assert.deepEqual(outbox.map((m) => m.to).sort(), ['owner@bridalvault.test', 'second@bridalvault.test']);
    const link = new URL(outbox[0]!.text.match(/Review and invite: (\S+)/)![1]!);
    assert.equal(link.pathname, '/admin/staff');
    assert.deepEqual(Object.fromEntries(link.searchParams), { invite: '1', name: 'Kavya Reddy', email: 'kavya@example.com' });
    assert.ok(outbox[0]!.text.includes('I start on Monday.'));
    assert.equal(await User.countDocuments({ email: 'kavya@example.com' }), 0);
    assert.ok(await AuditLog.exists({ action: 'user.access_request' }));
  });

  test('answers the same for an email that already has an account, and sends nothing', async () => {
    await makeUser('owner@bridalvault.test', 'admin');
    await makeUser('staff@bridalvault.test');
    await makeUser('kavya@bridalvault.test', 'staff', { status: 'invited' });
    for (const email of ['staff@bridalvault.test', 'kavya@bridalvault.test']) {
      const r = await ask({ name: 'Someone', email });
      assert.equal(r.status, 202);
      assert.deepEqual(r.body, { sent: true });
    }
    assert.equal(outbox.length, 0);
  });

  test('one request per email a day; links in the text are refused', async () => {
    await makeUser('owner@bridalvault.test', 'admin');
    assert.equal((await ask({ name: 'Kavya Reddy', email: 'kavya@example.com' })).status, 202);
    assert.equal((await ask({ name: 'Kavya Reddy', email: 'kavya@example.com' })).status, 429);
    const spam = await ask({ name: 'Win a prize', email: 'spam@example.com', message: 'Visit https://evil.example now' });
    assert.equal(spam.status, 400);
    assert.equal(outbox.length, 1);
  });
});

describe('password reset', () => {
  test('forgot password answers the same for unknown, deactivated and active emails; only the active one gets mail', async () => {
    await makeUser('staff@bridalvault.test');
    await makeUser('former@bridalvault.test', 'staff', { status: 'deactivated' });
    const send = (email: string) => call(forgot, '/api/password-reset', { method: 'POST', body: { email } });
    const [x, y, z] = [await send('nobody@bridalvault.test'), await send('former@bridalvault.test'), await send('staff@bridalvault.test')];
    for (const r of [x, y, z]) {
      assert.equal(r.status, 202);
      assert.deepEqual(r.body, { sent: true });
    }
    assert.deepEqual(outbox.map((m) => m.to), ['staff@bridalvault.test']);
    // 3 per email per 15 minutes.
    await send('staff@bridalvault.test');
    await send('staff@bridalvault.test');
    assert.equal((await send('staff@bridalvault.test')).status, 429);
  });

  test('a reset link lasts 30 minutes, works once, clears the lockout, signs every device out and sends a notice', async () => {
    const { id } = await makeUser('staff@bridalvault.test');
    const oldCookie = await signIn('staff@bridalvault.test');
    await User.updateOne({ _id: id }, { $set: { lockedUntil: new Date(Date.now() + 60_000), failedLoginCount: 3 } });
    await call(forgot, '/api/password-reset', { method: 'POST', body: { email: 'staff@bridalvault.test' } });
    const token = tokenFrom(outbox[0]!.text.match(/\/reset-password\/(\S+)/)![0]);
    const stored = await User.findById(id).select('+token').lean();
    assert.ok(Math.abs(stored!.token!.expiresAt.getTime() - Date.now() - RESET_TOKEN_TTL_MS) < 5_000);

    const body = { purpose: 'reset', password: NEW_PASSWORD, confirm: NEW_PASSWORD };
    const done = await call(acceptRoute, `/api/invites/${token}/accept`, { method: 'POST', params: { token }, body });
    assert.equal(done.status, 200);
    assert.equal(done.body.email, 'staff@bridalvault.test');
    const reuse = await call(acceptRoute, `/api/invites/${token}/accept`, { method: 'POST', params: { token }, body });
    assert.equal(reuse.body.error.code, 'INVITE_USED');

    assert.equal((await call(sessionsGet, '/api/me/sessions', { cookie: oldCookie })).status, 401, 'the old device is signed out');
    await signIn('staff@bridalvault.test', NEW_PASSWORD); // lock cleared
    assert.ok(outbox.some((m) => m.subject.includes('password was changed')));
    assert.ok(await AuditLog.exists({ action: 'user.password.reset', entityId: id }));
  });

  test('an expired reset link answers INVITE_EXPIRED', async () => {
    const { id } = await makeUser('staff@bridalvault.test');
    await call(forgot, '/api/password-reset', { method: 'POST', body: { email: 'staff@bridalvault.test' } });
    const token = tokenFrom(outbox[0]!.text.match(/\/reset-password\/(\S+)/)![0]);
    await User.updateOne({ _id: id }, { $set: { 'token.expiresAt': new Date(Date.now() - 1) } });
    const r = await call(acceptRoute, `/api/invites/${token}/accept`, { method: 'POST', params: { token }, body: { purpose: 'reset', password: NEW_PASSWORD, confirm: NEW_PASSWORD } });
    assert.equal(r.body.error.code, 'INVITE_EXPIRED');
  });
});

describe('first sign-in password change (D-343)', () => {
  test('one step: the right password signs in, the session says the password must change, only own-account routes work', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin', { firstLogin: true });
    const res = await login(request('/api/auth/login', { method: 'POST', body: { email: admin.email, password: PASSWORD } }));
    const r = await read(res.clone());
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.session.user.mustChangePassword, true);
    const cookie = cookieOf(res)!;

    const gated = await call(usersGet, '/api/users', { cookie });
    assert.equal(gated.status, 403);
    assert.equal(gated.body.error.code, 'PASSWORD_CHANGE_REQUIRED');
    assert.equal((await call(sessionRoute, '/api/auth/session', { cookie })).body.user.mustChangePassword, true);
    assert.equal((await call(sessionsGet, '/api/me/sessions', { cookie })).status, 200);

    const changed = await call(passwordChange, '/api/auth/password/change', { method: 'POST', cookie, body: { currentPassword: PASSWORD, password: NEW_PASSWORD, confirm: NEW_PASSWORD } });
    assert.equal(changed.status, 204, JSON.stringify(changed.body));
    // The same session is let through at once, and the next sign-in isn't asked again.
    assert.equal((await call(sessionRoute, '/api/auth/session', { cookie })).body.user.mustChangePassword, false);
    assert.equal((await call(usersGet, '/api/users', { cookie })).status, 200);
    const again = await read(await login(request('/api/auth/login', { method: 'POST', body: { email: admin.email, password: NEW_PASSWORD } })));
    assert.equal(again.body.session.user.mustChangePassword, false);
  });

  test('a password the person chose (invite, setup, reset) is never asked to change', async () => {
    await makeUser('staff@bridalvault.test');
    const r = await read(await login(request('/api/auth/login', { method: 'POST', body: { email: 'staff@bridalvault.test', password: PASSWORD } })));
    assert.equal(r.body.session.user.mustChangePassword, false);
  });

  test('an old mfaCode field is ignored: sign-in is one step for everyone', async () => {
    await makeUser('owner@bridalvault.test', 'admin');
    const r = await read(await login(request('/api/auth/login', { method: 'POST', body: { email: 'owner@bridalvault.test', password: PASSWORD, mfaCode: '123456' } })));
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.body.session.user).sort(), ['email', 'id', 'mustChangePassword', 'name', 'role']);
  });
});

describe('step-up', () => {
  test('sensitive routes answer STEP_UP_REQUIRED until a step-up, which lasts 5 minutes on that device only', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const target = await makeUser('staff@bridalvault.test');
    const cookie = await signIn(admin.email);
    const other = await signIn(admin.email);
    const patch = (c: string) => call(userPatch, `/api/users/${target.id}`, { method: 'PATCH', cookie: c, params: { id: target.id }, body: { status: 'deactivated' } });

    const first = await patch(cookie);
    assert.equal(first.status, 401);
    assert.equal(first.body.error.code, 'STEP_UP_REQUIRED');
    assert.deepEqual(first.body.error.details.methods, ['password']);
    // A name-only change isn't sensitive.
    assert.equal((await call(userPatch, `/api/users/${target.id}`, { method: 'PATCH', cookie, params: { id: target.id }, body: { name: 'Priya S' } })).status, 200);

    const wrongPw = await call(stepUpRoute, '/api/auth/step-up', { method: 'POST', cookie, body: { password: 'nope-nope-nope' } });
    assert.equal(wrongPw.body.error.code, 'INVALID_CREDENTIALS');
    await stepUp(cookie);
    assert.equal((await patch(other)).body.error.code, 'STEP_UP_REQUIRED', 'the other device is not stepped up');
    assert.equal((await patch(cookie)).status, 200);

    // Older than 5 minutes: required again.
    await AuthSession.updateMany({}, { $set: { stepUpAt: new Date(Date.now() - 5 * 60_000 - 1000) } });
    assert.equal((await call(userPatch, `/api/users/${target.id}`, { method: 'PATCH', cookie, params: { id: target.id }, body: { status: 'active' } })).body.error.code, 'STEP_UP_REQUIRED');
  });
});

describe('staff management rules', () => {
  test('an Admin can’t demote or deactivate themselves, but can demote another Admin (audited)', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const cookie = await signIn(admin.email);
    await stepUp(cookie);
    for (const body of [{ role: 'staff' }, { status: 'deactivated' }]) {
      const self = await call(userPatch, `/api/users/${admin.id}`, { method: 'PATCH', cookie, params: { id: admin.id }, body });
      assert.equal(self.status, 409);
      assert.equal(self.body.error.code, 'SELF_CHANGE_NOT_ALLOWED');
    }
    // An acting Admin is always an active Admin, so LAST_ADMIN only arises from a race (next test).
    const second = await makeUser('second@bridalvault.test', 'admin');
    const r = await call(userPatch, `/api/users/${second.id}`, { method: 'PATCH', cookie, params: { id: second.id }, body: { role: 'staff' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.role, 'staff');
    const row = await AuditLog.findOne({ action: 'user.role', entityId: second.id }).lean();
    assert.deepEqual([row!.before, row!.after], [{ role: 'admin' }, { role: 'staff' }]);
  });

  test('two Admins demoting each other at once: exactly one succeeds, one Admin remains', async () => {
    const a = await makeUser('a@bridalvault.test', 'admin');
    const b = await makeUser('b@bridalvault.test', 'admin');
    const ca = await signIn(a.email);
    const cb = await signIn(b.email);
    await stepUp(ca);
    await stepUp(cb);
    const [ra, rb] = await Promise.all([
      call(userPatch, `/api/users/${b.id}`, { method: 'PATCH', cookie: ca, params: { id: b.id }, body: { status: 'deactivated' } }),
      call(userPatch, `/api/users/${a.id}`, { method: 'PATCH', cookie: cb, params: { id: a.id }, body: { status: 'deactivated' } }),
    ]);
    const codes = [ra.status === 200 ? 'ok' : ra.body.error.code, rb.status === 200 ? 'ok' : rb.body.error.code].sort();
    // The loser is refused inside the transaction (LAST_ADMIN) or, if the winner committed first, at the guard (its own account is gone).
    assert.equal(codes[1], 'ok', JSON.stringify(codes));
    assert.ok(['LAST_ADMIN', 'UNAUTHENTICATED'].includes(codes[0]!), JSON.stringify(codes));
    assert.equal(await User.countDocuments({ role: 'admin', status: 'active' }), 1);
  });

  test('a role or status change signs that person out on their next request; reactivating an invite is refused', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const staff = await makeUser('staff@bridalvault.test');
    const invited = await makeUser('inv@bridalvault.test', 'staff', { status: 'invited' });
    const adminCookie = await signIn(admin.email);
    const staffCookie = await signIn(staff.email);
    await stepUp(adminCookie);
    await call(userPatch, `/api/users/${staff.id}`, { method: 'PATCH', cookie: adminCookie, params: { id: staff.id }, body: { role: 'admin' } });
    assert.equal((await call(sessionsGet, '/api/me/sessions', { cookie: staffCookie })).status, 401);
    const inv = await call(userPatch, `/api/users/${invited.id}`, { method: 'PATCH', cookie: adminCookie, params: { id: invited.id }, body: { status: 'active' } });
    assert.equal(inv.body.error.code, 'INVALID_TRANSITION');
  });

  test('unlock clears a lock; sign-out ends every session of that person', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const staff = await makeUser('staff@bridalvault.test');
    const adminCookie = await signIn(admin.email);
    const staffCookie = await signIn(staff.email);
    await User.updateOne({ _id: staff.id }, { $set: { lockedUntil: new Date(Date.now() + 600_000) } });
    const list = await call(usersGet, '/api/users', { cookie: adminCookie });
    assert.ok(list.body.items.find((u: { id: string }) => u.id === staff.id).lockedUntil);
    const unlocked = await call(userUnlock, `/api/users/${staff.id}/unlock`, { method: 'POST', cookie: adminCookie, params: { id: staff.id } });
    assert.equal(unlocked.body.user.lockedUntil, undefined);
    const out = await call(userSignOut, `/api/users/${staff.id}/sign-out`, { method: 'POST', cookie: adminCookie, params: { id: staff.id } });
    assert.equal(out.body.revoked, 1);
    assert.equal((await call(sessionsGet, '/api/me/sessions', { cookie: staffCookie })).status, 401);
    assert.ok(await AuditLog.exists({ action: 'user.unlock', entityId: staff.id }));
  });

  test('the directory lists active people with id, name and role only', async () => {
    await makeUser('staff@bridalvault.test');
    await makeUser('gone@bridalvault.test', 'staff', { status: 'deactivated' });
    const cookie = await signIn('staff@bridalvault.test');
    const r = await call(directoryGet, '/api/users/directory', { cookie });
    assert.equal(r.body.users.length, 1);
    assert.deepEqual(Object.keys(r.body.users[0]).sort(), ['id', 'name', 'role']);
  });
});

describe('settings', () => {
  async function adminSession() {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    await StoreSettingsModel.updateOne({ _id: 'store' }, { $set: { storeName: 'The Bridal Vault' } }, { upsert: true }); // what setup leaves
    const cookie = await signIn(admin.email);
    await stepUp(cookie);
    return cookie;
  }

  test('a fresh store reads with defaults; Staff get the POS subset only; public answers without a session', async () => {
    const cookie = await adminSession();
    const full = await call(settingsGet, '/api/settings', { cookie });
    assert.equal(full.body.storeName, 'The Bridal Vault');
    assert.equal(full.body.currency, 'INR');
    assert.equal(full.body.kiosk.exitPinSet, false);
    await makeUser('staff@bridalvault.test');
    const staffCookie = await signIn('staff@bridalvault.test');
    assert.equal((await call(settingsGet, '/api/settings', { cookie: staffCookie })).status, 403);
    const pos = await call(settingsPos, '/api/settings/pos', { cookie: staffCookie });
    assert.equal(pos.body.invoicePrefix, 'TBV');
    assert.equal(pos.body.kiosk, undefined);
    const pub = await call(settingsPublic, '/api/settings/public');
    assert.deepEqual(Object.keys(pub.body).sort(), ['currency', 'currencyMinorDigits', 'locale', 'storeName', 'termsVersion', 'timezone']);
  });

  test('a save checks the version, hashes the PIN, bumps the terms version and is audited before and after', async () => {
    const cookie = await adminSession();
    const v = (await call(settingsGet, '/api/settings', { cookie })).body.version;
    const saved = await call(settingsPatch, '/api/settings', { method: 'PATCH', cookie, body: { version: v, kiosk: { showPrices: false, idleSeconds: 90, exitPin: '4826' }, terms: { version: 99, text: 'New terms.', refundPolicy: '' } } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.version, v + 1);
    assert.equal(saved.body.kiosk.exitPinSet, true);
    assert.equal(saved.body.terms.version, 2, 'the server sets the terms version');
    const raw = await StoreSettingsModel.findById('store').lean();
    assert.ok(raw!.kiosk!.exitPinHash!.startsWith('$2b$12$'));
    const row = await AuditLog.findOne({ action: 'settings.update' }).lean();
    assert.deepEqual((row!.meta as { sections: string[] }).sections.sort(), ['kiosk', 'terms']);
    assert.ok(!JSON.stringify(row).includes('4826') && !JSON.stringify(row).includes('$2b$'), 'no PIN or hash in the audit row');

    const stale = await call(settingsPatch, '/api/settings', { method: 'PATCH', cookie, body: { version: v, storeName: 'X' } });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error.code, 'STALE_VERSION');
  });

  test('the save answers exactly what a fresh read returns, even when optional rental fields are left out', async () => {
    const cookie = await adminSession();
    const v = (await call(settingsGet, '/api/settings', { cookie })).body.version;
    const rental = { defaultBufferDays: 3, depositRule: { type: 'per_product', value: 0 }, lateFee: { type: 'per_day_flat', value: 50000, graceDays: 1 }, requireFullPaymentAtPickup: true };
    const saved = await call(settingsPatch, '/api/settings', { method: 'PATCH', cookie, body: { version: v, rental } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.rental.earlyPickupDays, 0, 'defaults fill what the save left out');
    assert.deepEqual(saved.body, (await call(settingsGet, '/api/settings', { cookie })).body);
  });

  test('currency locks after the first order; tax must name a default rate; settings need a step-up', async () => {
    const cookie = await adminSession();
    const v = (await call(settingsGet, '/api/settings', { cookie })).body.version;
    const badTax = await call(settingsPatch, '/api/settings', { method: 'PATCH', cookie, body: { version: v, tax: { mode: 'inclusive', rates: [{ id: 'g', label: 'GST 18%', percentBp: 1800 }], defaultRateId: 'nope' } } });
    assert.equal(badTax.body.error.code, 'VALIDATION_FAILED');
    await Order.collection.insertOne({ number: 'TBV-1' });
    const locked = await call(settingsPatch, '/api/settings', { method: 'PATCH', cookie, body: { version: v, currency: 'USD', currencyMinorDigits: 2 } });
    assert.equal(locked.body.error.code, 'CURRENCY_LOCKED', JSON.stringify(locked.body));
    await AuthSession.updateMany({}, { $set: { stepUpAt: null } });
    assert.equal((await call(settingsPatch, '/api/settings', { method: 'PATCH', cookie, body: { version: v, storeName: 'Y' } })).body.error.code, 'STEP_UP_REQUIRED');
  });

  test('out-of-range numbers are refused', async () => {
    const cookie = await adminSession();
    const r = await call(settingsPatch, '/api/settings', { method: 'PATCH', cookie, body: { version: 1, staffMaxDiscountPercent: 150 } });
    assert.equal(r.body.error.code, 'VALIDATION_FAILED');
  });
});

describe('password change and devices', () => {
  test('changing the password keeps this device, signs the others out and emails a notice', async () => {
    await makeUser('staff@bridalvault.test');
    const here = await signIn('staff@bridalvault.test', PASSWORD, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Chrome/131.0 Safari/537.36');
    const there = await signIn('staff@bridalvault.test', PASSWORD, 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
    const list = await call(sessionsGet, '/api/me/sessions', { cookie: here });
    assert.deepEqual(list.body.items.map((s: { device: string; current: boolean }) => `${s.device}${s.current ? ' *' : ''}`).sort(), ['Chrome on macOS *', 'Safari on iPad']);

    const wrong = await call(passwordChange, '/api/auth/password/change', { method: 'POST', cookie: here, body: { currentPassword: 'not-it-at-all', password: NEW_PASSWORD, confirm: NEW_PASSWORD } });
    assert.deepEqual(wrong.body.error.details.issues[0].path, ['currentPassword']);
    const done = await call(passwordChange, '/api/auth/password/change', { method: 'POST', cookie: here, body: { currentPassword: PASSWORD, password: NEW_PASSWORD, confirm: NEW_PASSWORD } });
    assert.equal(done.status, 204);
    assert.equal((await call(sessionsGet, '/api/me/sessions', { cookie: here })).status, 200, 'this device stays signed in');
    assert.equal((await call(sessionsGet, '/api/me/sessions', { cookie: there })).status, 401, 'the other is signed out');
    assert.ok(outbox.some((m) => m.subject.includes('password was changed') && !m.text.includes(NEW_PASSWORD)));
  });

  test('revoking a device: mine only (someone else’s reads as not found); revoke-others keeps this one', async () => {
    await makeUser('staff@bridalvault.test');
    const other = await makeUser('other@bridalvault.test');
    const here = await signIn('staff@bridalvault.test');
    const there = await signIn('staff@bridalvault.test');
    await signIn(other.email);
    const theirs = String((await AuthSession.findOne({ userId: other.id }).lean())!._id);
    assert.equal((await call(sessionDelete, `/api/me/sessions/${theirs}`, { method: 'DELETE', cookie: here, params: { sid: theirs } })).status, 404);
    const r = await call(revokeOthers, '/api/me/sessions/revoke-others', { method: 'POST', cookie: here });
    assert.equal(r.body.revoked, 1);
    assert.equal((await call(sessionsGet, '/api/me/sessions', { cookie: there })).status, 401);
    assert.equal((await call(sessionsGet, '/api/me/sessions', { cookie: here })).body.items.length, 1);
  });
});

describe('breached passwords (k-anonymity)', () => {
  test('a breached password is refused, only a 5-character prefix leaves the server, and an outage fails open', async () => {
    const { id } = await makeUser('staff@bridalvault.test');
    const cookie = await signIn('staff@bridalvault.test');
    const { createHash } = await import('node:crypto');
    const sha = createHash('sha1').update(NEW_PASSWORD).digest('hex').toUpperCase();
    const urls: string[] = [];
    setPwnedFetch(async (url, init) => {
      urls.push(url);
      assert.equal((init.headers as Record<string, string>)['Add-Padding'], 'true');
      return new Response(`${sha.slice(5)}:42\r\nABCDEF0123456789ABCDEF0123456789ABC:0\r\n`);
    });
    const breached = await call(passwordChange, '/api/auth/password/change', { method: 'POST', cookie, body: { currentPassword: PASSWORD, password: NEW_PASSWORD, confirm: NEW_PASSWORD } });
    assert.equal(breached.status, 400);
    assert.match(breached.body.error.message, /data breach/);
    assert.deepEqual(urls, [`https://api.pwnedpasswords.com/range/${sha.slice(0, 5)}`]);
    assert.ok(!urls[0]!.includes(sha.slice(5)), 'the suffix never leaves');

    setPwnedFetch(async () => {
      throw new Error('ECONNREFUSED');
    });
    const ok = await call(passwordChange, '/api/auth/password/change', { method: 'POST', cookie, body: { currentPassword: PASSWORD, password: NEW_PASSWORD, confirm: NEW_PASSWORD } });
    assert.equal(ok.status, 204, 'fails open');
    assert.ok(await User.exists({ _id: id }));
  });
});

describe('staff phone, WhatsApp invite and delete (D-320, D-321)', () => {
  const whatsapp: OutgoingWhatsApp[] = [];
  const capture = () =>
    setWhatsAppTransport(async (m) => {
      whatsapp.push(m);
      return { id: `wamid.${whatsapp.length}` };
    });
  beforeEach(() => {
    whatsapp.length = 0;
    capture();
  });
  after(() => setWhatsAppTransport(null));

  const invite = (cookie: string, body: Record<string, unknown>) => call(usersPost, '/api/users', { method: 'POST', cookie, body: { name: 'Kavya Reddy', email: 'kavya@bridalvault.test', role: 'staff', ...body } });

  test('an invite needs a mobile number with its country code', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const cookie = await signIn(admin.email);
    for (const phone of [undefined, '', '98201 23456', '+91 12', '+91 98201 23456 7890 12', '+91 98201 abc']) {
      const r = await invite(cookie, { phone });
      assert.equal(r.status, 400, `phone ${JSON.stringify(phone)}`);
      assert.equal(r.body.error.code, 'VALIDATION_FAILED');
    }
    assert.equal(await User.countDocuments({ status: 'invited' }), 0);
    assert.equal(whatsapp.length, 0);
  });

  test('the invite link goes out on WhatsApp too (template, digits only); a resend sends the new link; a reset link doesn’t', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const cookie = await signIn(admin.email);
    const r = await invite(cookie, { phone: '  +91  98201-23456 ' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.user.phone, '+91 98201-23456');
    assert.equal(r.body.invite.whatsapp, 'sent');
    assert.equal(whatsapp.length, 1);
    const [msg] = whatsapp;
    assert.equal(msg!.to, '919820123456');
    assert.equal(msg!.template, 'staff_invite');
    assert.equal(msg!.params.length, 3);
    assert.equal(msg!.params[0], 'Kavya Reddy');
    assert.equal(msg!.params[2], r.body.invite.url);
    // The audit row never carries the number.
    const audit = await AuditLog.findOne({ action: 'user.invite' }).lean();
    assert.ok(!JSON.stringify(audit).includes('98201'));
    const id = r.body.user.id;

    const again = await call(inviteSend, `/api/users/${id}/invite`, { method: 'POST', cookie, params: { id }, body: { purpose: 'invite' } });
    assert.equal(again.body.whatsapp, 'sent');
    assert.equal(whatsapp.length, 2);
    assert.equal(whatsapp[1]!.params[2], again.body.url);
    assert.notEqual(again.body.url, r.body.invite.url);

    // A reset link sets that person's password: a step-up first (B8, D-357).
    const noStepUp = await call(inviteSend, `/api/users/${admin.id}/invite`, { method: 'POST', cookie, params: { id: admin.id }, body: { purpose: 'reset' } });
    assert.equal(noStepUp.body.error.code, 'STEP_UP_REQUIRED');
    await stepUp(cookie);
    const reset = await call(inviteSend, `/api/users/${admin.id}/invite`, { method: 'POST', cookie, params: { id: admin.id }, body: { purpose: 'reset' } });
    assert.equal(reset.status, 200);
    assert.equal(reset.body.whatsapp, undefined);
    assert.equal(whatsapp.length, 2);
  });

  test('a failed or unconfigured WhatsApp never blocks the invite', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const cookie = await signIn(admin.email);
    setWhatsAppTransport(async () => {
      throw new Error('whatsapp_400');
    });
    const failed = await invite(cookie, { phone: '+91 98201 23456' });
    assert.equal(failed.status, 201);
    assert.equal(failed.body.invite.whatsapp, 'failed');
    assert.ok(outbox.some((m) => m.to === 'kavya@bridalvault.test'), 'the email still went');
    setWhatsAppTransport(null);
    const off = await invite(cookie, { email: 'arjun@bridalvault.test', phone: '+91 98201 65432' });
    assert.equal(off.status, 201);
    assert.equal(off.body.invite.whatsapp, 'off');
  });

  test('delete needs a step-up and never targets yourself', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const staff = await makeUser('staff@bridalvault.test');
    const cookie = await signIn(admin.email);
    const cold = await call(userDelete, `/api/users/${staff.id}`, { method: 'DELETE', cookie, params: { id: staff.id } });
    assert.equal(cold.status, 401);
    assert.equal(cold.body.error.code, 'STEP_UP_REQUIRED');
    await stepUp(cookie);
    const self = await call(userDelete, `/api/users/${admin.id}`, { method: 'DELETE', cookie, params: { id: admin.id } });
    assert.equal(self.status, 409);
    assert.equal(self.body.error.code, 'SELF_CHANGE_NOT_ALLOWED');
    assert.ok(await User.exists({ _id: staff.id, deletedAt: null }));
  });

  test('deleting someone who never accepted removes them and their link', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const cookie = await signIn(admin.email);
    await stepUp(cookie);
    const created = await invite(cookie, { phone: '+91 98201 23456' });
    const id = created.body.user.id;
    const token = tokenFrom(created.body.invite.url);
    assert.equal((await call(userDelete, `/api/users/${id}`, { method: 'DELETE', cookie, params: { id } })).status, 204);
    assert.equal(await User.exists({ _id: id }), null);
    assert.equal((await call(inviteGet, `/api/invites/${token}?purpose=invite`, { params: { token } })).body.error.code, 'INVITE_INVALID');
    const row = await AuditLog.findOne({ action: 'user.delete', entityId: id }).lean();
    assert.deepEqual([row!.before, row!.meta], [{ role: 'staff', status: 'invited' }, { erased: false }]);
  });

  test('deleting a team member erases their details, keeps the name for history, ends their sessions and frees the email', async () => {
    const admin = await makeUser('owner@bridalvault.test', 'admin');
    const staff = await makeUser('staff@bridalvault.test');
    await User.updateOne({ _id: staff.id }, { $set: { phone: '+91 98201 23456' } });
    const cookie = await signIn(admin.email);
    const staffCookie = await signIn(staff.email);
    await stepUp(cookie);
    assert.equal((await call(userDelete, `/api/users/${staff.id}`, { method: 'DELETE', cookie, params: { id: staff.id } })).status, 204);

    const row = await User.findById(staff.id).select('+passwordHash +token').lean();
    assert.equal(row!.name, 'Priya Sharma');
    assert.equal(row!.email, `deleted-${staff.id}@deleted.invalid`);
    assert.equal(row!.phone, undefined);
    assert.equal(row!.passwordHash, null);
    assert.equal(row!.status, 'deactivated');
    assert.ok(row!.deletedAt);
    assert.equal((await call(sessionsGet, '/api/me/sessions', { cookie: staffCookie })).status, 401, 'their open session ended');
    const relogin = await login(request('/api/auth/login', { method: 'POST', body: { email: staff.email, password: PASSWORD } }));
    assert.notEqual(relogin.status, 200);

    const list = await call(usersGet, '/api/users', { cookie });
    assert.ok(!list.body.items.some((u: { id: string }) => u.id === staff.id), 'gone from the list');
    for (const [handler, path, body] of [[userPatch, '', { name: 'Back' }], [userUnlock, '/unlock', undefined], [userDelete, '', undefined]] as const) {
      const r = await call(handler, `/api/users/${staff.id}${path}`, { method: handler === userPatch ? 'PATCH' : handler === userDelete ? 'DELETE' : 'POST', cookie, params: { id: staff.id }, body });
      assert.equal(r.status, 404, `${path || 'PATCH/DELETE'} on a deleted person`);
    }
    const audit = await AuditLog.findOne({ action: 'user.delete', entityId: staff.id }).lean();
    assert.deepEqual([audit!.before, audit!.meta], [{ role: 'staff', status: 'active' }, { erased: true }]);
    assert.ok(!JSON.stringify(audit).includes('staff@bridalvault.test'));

    const reinvite = await invite(cookie, { email: staff.email, phone: '+91 98201 23456' });
    assert.equal(reinvite.status, 201, 'the email can be invited again');
  });

  test('two Admins deleting each other at once: exactly one succeeds, one Admin remains', async () => {
    const a = await makeUser('a@bridalvault.test', 'admin');
    const b = await makeUser('b@bridalvault.test', 'admin');
    const ca = await signIn(a.email);
    const cb = await signIn(b.email);
    await stepUp(ca);
    await stepUp(cb);
    const [ra, rb] = await Promise.all([
      call(userDelete, `/api/users/${b.id}`, { method: 'DELETE', cookie: ca, params: { id: b.id } }),
      call(userDelete, `/api/users/${a.id}`, { method: 'DELETE', cookie: cb, params: { id: a.id } }),
    ]);
    const codes = [ra.status === 204 ? 'ok' : ra.body.error.code, rb.status === 204 ? 'ok' : rb.body.error.code].sort();
    assert.equal(codes[1], 'ok', JSON.stringify(codes));
    assert.ok(['LAST_ADMIN', 'UNAUTHENTICATED'].includes(codes[0]!), JSON.stringify(codes));
    assert.equal(await User.countDocuments({ role: 'admin', status: 'active', deletedAt: null }), 1);
  });
});
