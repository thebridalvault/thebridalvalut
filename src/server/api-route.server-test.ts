import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { KioskDevice } from '@/models/KioskDevice';
import { apiRoute, json } from './api-route';
import { sha256 } from './crypto';
import { resetEnvCache } from './env';
import { ApiFailure } from './errors';
import { startTestDb } from './test/mongo';
import { admin, ORIGIN, read, request, staff, useTestSessions } from './test/requests';

/*
 * B0 security rules for every route (docs/backend/api-contract.md §1): auth, permission, first-sign-in password
 * gate, origin, body size, validation, step-up, idempotency, rate limits, error envelope.
 */

let db: Awaited<ReturnType<typeof startTestDb>>;
before(async () => {
  db = await startTestDb();
  useTestSessions();
});
after(async () => db.stop());
beforeEach(async () => db.reset());

const ok = async () => ({ ok: true });

describe('auth kinds', () => {
  const sessionRoute = apiRoute({ permission: 'orders:read', auth: 'session' }, ok);
  const deviceRoute = apiRoute({ permission: 'kiosk:read', auth: 'device' }, ok);
  const kioskRoute = apiRoute({ permission: 'kiosk:read', auth: 'session_or_device' }, ok);
  const cronRoute = apiRoute({ permission: 'cron:run', auth: 'cron' }, ok);

  test('a session route without a session answers 401 UNAUTHENTICATED', async () => {
    const r = await read(await sessionRoute(request('/api/orders')));
    assert.equal(r.status, 401);
    assert.equal(r.body.error.code, 'UNAUTHENTICATED');
    assert.ok(r.headers.get('x-request-id'));
  });

  test('a device route without a paired device answers 401 DEVICE_REVOKED', async () => {
    const r = await read(await deviceRoute(request('/api/kiosk/settings')));
    assert.equal(r.status, 401);
    assert.equal(r.body.error.code, 'DEVICE_REVOKED');
  });

  test('a paired device passes; once revoked it gets DEVICE_REVOKED', async () => {
    const token = 'x'.repeat(43);
    const device = await KioskDevice.create({ name: 'Front tablet', deviceTokenHash: sha256(token), pairedAt: new Date(), createdBy: admin.id });
    const req = () => request('/api/kiosk/settings', { headers: { cookie: `tbv_device=${token}` } });
    assert.equal((await deviceRoute(req())).status, 200);
    await KioskDevice.updateOne({ _id: device._id }, { $set: { revokedAt: new Date() } });
    const r = await read(await deviceRoute(req()));
    assert.equal(r.body.error.code, 'DEVICE_REVOKED');
  });

  test('a made-up device cookie is rejected', async () => {
    const r = await read(await deviceRoute(request('/api/kiosk/settings', { headers: { cookie: `tbv_device=${'y'.repeat(43)}` } })));
    assert.equal(r.status, 401);
  });

  test('kiosk routes accept an Admin preview but not Staff', async () => {
    assert.equal((await kioskRoute(request('/api/kiosk/settings', { user: admin }))).status, 200);
    const r = await read(await kioskRoute(request('/api/kiosk/settings', { user: staff })));
    assert.equal(r.status, 403);
  });

  test('cron needs the bearer secret', async () => {
    process.env.CRON_SECRET = 'c'.repeat(40);
    resetEnvCache();
    assert.equal((await cronRoute(request('/api/cron/daily'))).status, 401);
    assert.equal((await cronRoute(request('/api/cron/daily', { headers: { authorization: 'Bearer wrong' } }))).status, 401);
    assert.equal((await cronRoute(request('/api/cron/daily', { headers: { authorization: `Bearer ${'c'.repeat(40)}` } }))).status, 200);
    delete process.env.CRON_SECRET;
    resetEnvCache();
  });

  test('a session can never call a cron route', async () => {
    const r = await read(await cronRoute(request('/api/cron/daily', { user: admin })));
    assert.equal(r.status, 401);
  });
});

describe('permissions', () => {
  const adminRoute = apiRoute({ permission: 'reports:read', auth: 'session' }, ok);
  const selfRoute = apiRoute({ permission: 'session:self', auth: 'session' }, ok);

  test('Staff on an Admin route gets 403 FORBIDDEN naming the permission', async () => {
    const r = await read(await adminRoute(request('/api/reports/revenue', { user: staff })));
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, 'FORBIDDEN');
    assert.deepEqual(r.body.error.details.required, ['reports:read']);
  });

  test('an Admin who has set their own password passes', async () => {
    assert.equal((await adminRoute(request('/api/reports/revenue', { user: admin }))).status, 200);
  });

  test('a first sign-in gets PASSWORD_CHANGE_REQUIRED, except on session:self routes (D-343)', async () => {
    for (const user of [{ ...admin, mustChangePassword: true }, { ...staff, mustChangePassword: true }]) {
      const route = apiRoute({ permission: 'orders:read', auth: 'session' }, ok);
      const r = await read(await route(request('/api/orders', { user })));
      assert.equal(r.status, 403);
      assert.equal(r.body.error.code, 'PASSWORD_CHANGE_REQUIRED');
      assert.equal((await selfRoute(request('/api/me/sessions', { user }))).status, 200);
    }
  });
});

describe('request hygiene', () => {
  const post = apiRoute({ permission: 'customers:write', auth: 'session', body: z.object({ name: z.string().min(1) }) }, async ({ body }) => json({ received: body }, 201));

  test('a POST from another origin is refused', async () => {
    const r = await read(await post(request('/api/customers', { method: 'POST', user: staff, body: { name: 'A' }, origin: 'https://evil.example' })));
    assert.equal(r.status, 403);
    assert.equal(r.body.error.details.reason, 'origin');
  });

  test('a POST with neither Origin nor Referer is refused', async () => {
    const r = await read(await post(request('/api/customers', { method: 'POST', user: staff, body: { name: 'A' }, origin: null })));
    assert.equal(r.status, 403);
  });

  test('a same-origin Referer no longer stands in for Origin (B1)', async () => {
    const r = await read(await post(request('/api/customers', { method: 'POST', user: staff, body: { name: 'A' }, origin: null, headers: { referer: `${ORIGIN}/pos` } })));
    assert.equal(r.status, 403);
    assert.equal(r.body.error.details.reason, 'origin');
  });

  test('unknown fields never reach the handler (no mass assignment)', async () => {
    const r = await read(await post(request('/api/customers', { method: 'POST', user: staff, body: { name: 'Asha', role: 'admin', $where: '1' } })));
    assert.equal(r.status, 201);
    assert.deepEqual(r.body.received, { name: 'Asha' });
  });

  test('invalid input answers 400 VALIDATION_FAILED with Zod issues', async () => {
    const r = await read(await post(request('/api/customers', { method: 'POST', user: staff, body: { name: '' } })));
    assert.equal(r.status, 400);
    assert.equal(r.body.error.code, 'VALIDATION_FAILED');
    assert.deepEqual(r.body.error.details.issues[0].path, ['name']);
  });

  test('broken JSON answers 400', async () => {
    const r = await read(await post(request('/api/customers', { method: 'POST', user: staff, body: '{"name":' })));
    assert.equal(r.status, 400);
    assert.equal(r.body.error.code, 'VALIDATION_FAILED');
  });

  test('a body over the limit answers 413 before auth or parsing', async () => {
    const r = await read(await post(request('/api/customers', { method: 'POST', body: { name: 'x'.repeat(110 * 1024) } })));
    assert.equal(r.status, 413);
    assert.equal(r.body.error.code, 'PAYLOAD_TOO_LARGE');
  });

  test('query and params are validated too', async () => {
    const route = apiRoute({ permission: 'orders:read', auth: 'session', params: z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) }), query: z.object({ page: z.coerce.number().int().min(1) }) }, async ({ params, query }) => ({ params, query }));
    const bad = await read(await route(request('/api/orders/nope?page=1', { user: staff }), { params: Promise.resolve({ id: 'nope' }) }));
    assert.equal(bad.status, 400);
    const good = await read(await route(request('/api/orders/66010000000000000000000c?page=2', { user: staff }), { params: Promise.resolve({ id: '66010000000000000000000c' }) }));
    assert.deepEqual(good.body, { params: { id: '66010000000000000000000c' }, query: { page: 2 } });
  });
});

describe('errors', () => {
  test('an unexpected error answers 500 INTERNAL with a request id and no stack', async () => {
    const route = apiRoute({ permission: 'public', auth: 'public' }, async () => {
      throw new Error('secret detail from the database');
    });
    const r = await read(await route(request('/api/x')));
    assert.equal(r.status, 500);
    assert.equal(r.body.error.code, 'INTERNAL');
    assert.equal(r.body.error.details.requestId, r.headers.get('x-request-id'));
    assert.ok(!JSON.stringify(r.body).includes('secret detail'));
  });

  test('ApiFailure keeps its code, status and details', async () => {
    const route = apiRoute({ permission: 'public', auth: 'public' }, async () => {
      throw new ApiFailure('STALE_VERSION', 'Someone else saved this first.', { current: 3 });
    });
    const r = await read(await route(request('/api/x')));
    assert.equal(r.status, 409);
    assert.deepEqual(r.body.error, { code: 'STALE_VERSION', message: 'Someone else saved this first.', details: { current: 3 } });
  });

  test('maintenance mode answers 503 with Retry-After, except health', async () => {
    process.env.MAINTENANCE_MODE = '1';
    const route = apiRoute({ permission: 'public', auth: 'public' }, ok);
    const r = await route(request('/api/x'));
    assert.equal(r.status, 503);
    assert.equal(r.headers.get('retry-after'), '300');
    assert.equal((await route(request('/api/health'))).status, 200);
    delete process.env.MAINTENANCE_MODE;
  });

  test('responses are not cacheable', async () => {
    const route = apiRoute({ permission: 'public', auth: 'public' }, ok);
    assert.equal((await route(request('/api/x'))).headers.get('cache-control'), 'no-store');
  });
});

describe('step-up (D-232)', () => {
  const route = apiRoute({ permission: 'orders:refund', auth: 'session', stepUp: true }, ok);
  const conditional = apiRoute({ permission: 'settings:write', auth: 'session', body: z.object({ currency: z.string().optional(), storeName: z.string().optional() }), stepUp: ({ body }) => body.currency !== undefined }, ok);

  test('without a recent step-up the action answers 401 STEP_UP_REQUIRED with the methods', async () => {
    const r = await read(await route(request('/api/orders/x/refunds', { method: 'POST', user: admin })));
    assert.equal(r.status, 401);
    assert.equal(r.body.error.code, 'STEP_UP_REQUIRED');
    assert.deepEqual(r.body.error.details.methods, ['password']);
  });

  test('a step-up within 10 minutes passes; an older one does not', async () => {
    assert.equal((await route(request('/x', { method: 'POST', user: { ...admin, stepUpAt: Date.now() - 60_000 } }))).status, 200);
    assert.equal((await route(request('/x', { method: 'POST', user: { ...admin, stepUpAt: Date.now() - 11 * 60_000 } }))).status, 401);
  });

  test('a conditional step-up applies only to the sensitive input', async () => {
    assert.equal((await conditional(request('/api/settings', { method: 'POST', user: admin, body: { storeName: 'Vault' } }))).status, 200);
    assert.equal((await conditional(request('/api/settings', { method: 'POST', user: admin, body: { currency: 'USD' } }))).status, 401);
  });
});

describe('idempotency (D-14)', () => {
  let calls = 0;
  const route = apiRoute({ permission: 'orders:create', auth: 'session', idempotent: true, body: z.object({ total: z.number() }) }, async ({ body, idempotencyKey }) => {
    calls += 1;
    if (body.total < 0) throw new ApiFailure('BOOKING_CONFLICT', 'Taken.', { lines: [] });
    return json({ orderNumber: `TBV-${calls}`, key: idempotencyKey }, 201);
  });
  const send = (key: string | undefined, total = 100, user = staff) =>
    route(request('/api/orders', { method: 'POST', user, body: { total }, headers: key ? { 'idempotency-key': key } : {} }));

  beforeEach(() => {
    calls = 0;
  });

  test('a missing or malformed key answers 400', async () => {
    assert.equal((await send(undefined)).status, 400);
    assert.equal((await send('not-a-uuid')).status, 400);
    assert.equal(calls, 0);
  });

  test('a replay returns the first response and runs the handler once', async () => {
    const key = randomUUID();
    const first = await read(await send(key));
    const second = await read(await send(key));
    assert.equal(first.status, 201);
    assert.deepEqual(second.body, first.body);
    assert.equal(second.status, 201);
    assert.equal(second.headers.get('idempotent-replayed'), 'true');
    assert.equal(calls, 1);
  });

  test('the same key with a different body answers 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const key = randomUUID();
    await send(key, 100);
    const r = await read(await send(key, 200));
    assert.equal(r.body.error.code, 'IDEMPOTENCY_KEY_REUSED');
    assert.equal(calls, 1);
  });

  test('keys are scoped per actor: another user with the same key runs fresh', async () => {
    const key = randomUUID();
    await send(key, 100, staff);
    await send(key, 100, admin);
    assert.equal(calls, 2);
  });

  test('a failed request frees its key so the retry runs', async () => {
    const key = randomUUID();
    assert.equal((await send(key, -1)).status, 409);
    assert.equal((await send(key, -1)).status, 409);
    assert.equal(calls, 2);
  });

  test('two requests racing with one key: one runs, the other is told to retry', async () => {
    const slow = apiRoute({ permission: 'orders:create', auth: 'session', idempotent: true }, async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 150));
      return json({ done: true }, 201);
    });
    const key = randomUUID();
    const make = () => slow(request('/api/orders', { method: 'POST', user: staff, body: {}, headers: { 'idempotency-key': key } }));
    const [a, b] = await Promise.all([make(), make()]);
    const codes = [a.status, b.status].sort();
    assert.deepEqual(codes, [201, 409]);
    assert.equal(calls, 1);
  });
});

describe('rate limits (D-243)', () => {
  test('over the limit answers 429 RATE_LIMITED with Retry-After', async (t) => {
    process.env.TRUST_PROXY = 'true';
    resetEnvCache();
    t.after(() => {
      delete process.env.TRUST_PROXY;
      resetEnvCache();
    });
    const route = apiRoute({ permission: 'public', auth: 'public', rateLimit: { key: 'ip', limit: 2, windowSec: 60 } }, ok);
    const hit = () => route(request('/api/setup/status', { headers: { 'x-forwarded-for': '203.0.113.9' } }));
    assert.equal((await hit()).status, 200);
    assert.equal((await hit()).status, 200);
    const r = await read(await hit());
    assert.equal(r.status, 429);
    assert.equal(r.body.error.code, 'RATE_LIMITED');
    assert.ok(r.body.error.details.retryAfterSec > 0);
    assert.equal(r.headers.get('retry-after'), String(r.body.error.details.retryAfterSec));
    // A different address has its own window.
    assert.equal((await route(request('/api/setup/status', { headers: { 'x-forwarded-for': '198.51.100.4' } }))).status, 200);
  });

  test('without TRUST_PROXY a forged X-Forwarded-For doesn’t buy a fresh window', async () => {
    const route = apiRoute({ permission: 'public', auth: 'public', rateLimit: { key: 'ip', limit: 1, windowSec: 60 } }, ok);
    assert.equal((await route(request('/api/setup/status', { headers: { 'x-forwarded-for': '203.0.113.1' } }))).status, 200);
    assert.equal((await route(request('/api/setup/status', { headers: { 'x-forwarded-for': '203.0.113.2' } }))).status, 429);
  });

  test('email-keyed limits count per email, case-insensitively', async () => {
    const route = apiRoute({ permission: 'public', auth: 'public', body: z.object({ email: z.string() }), rateLimit: { key: 'email', limit: 1, windowSec: 60 } }, ok);
    const send = (email: string) => route(request('/api/password-reset', { method: 'POST', body: { email } }));
    assert.equal((await send('Asha@Example.com')).status, 200);
    assert.equal((await send('asha@example.com')).status, 429);
    assert.equal((await send('other@example.com')).status, 200);
  });
});
