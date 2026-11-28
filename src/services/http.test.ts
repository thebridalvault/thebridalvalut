import '@/test/dom';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { orders } from './orders';
import { applyFieldErrors, ApiError, describeError, fieldErrors } from './errors';
import { DEVICE_REVOKED_EVENT, FORBIDDEN_EVENT, PASSWORD_CHANGE_EVENT, UNAUTHENTICATED_EVENT, http, setStepUpHandler } from './http';

/*
 * The one API client (go-live, D-372): every failure goes through the same path for JSON and CSV
 * requests, and each status gets the same treatment wherever it comes from.
 */

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
}

let sent: Sent[] = [];
let replies: (() => Response)[] = [];
const realFetch = globalThis.fetch;

const envelope = (status: number, code: string, message = code, details?: Record<string, unknown>, headers: Record<string, string> = {}) => () =>
  new Response(JSON.stringify({ error: { code, message, ...(details ? { details } : {}) } }), { status, headers: { 'content-type': 'application/json', ...headers } });
const ok = (body: unknown = { ok: true }) => () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

function events(...names: string[]) {
  const seen: string[] = [];
  const off = names.map((n) => {
    const fn = () => seen.push(n);
    window.addEventListener(n, fn);
    return () => window.removeEventListener(n, fn);
  });
  return { seen, off: () => off.forEach((f) => f()) };
}

beforeEach(() => {
  sent = [];
  replies = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: String(input), method: init?.method ?? 'GET', headers: (init?.headers ?? {}) as Record<string, string> });
    const next = replies.shift();
    if (!next) throw new Error('no reply queued');
    return next();
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('http: one error path', () => {
  it('401 UNAUTHENTICATED fires the session check (session-expired modal), JSON and CSV alike', async () => {
    const ev = events(UNAUTHENTICATED_EVENT);
    replies.push(envelope(401, 'UNAUTHENTICATED'), envelope(401, 'UNAUTHENTICATED'));
    await assert.rejects(http.get('/api/bookings'), (e: ApiError) => e.code === 'UNAUTHENTICATED' && e.status === 401);
    await assert.rejects(http.text('/api/reports/revenue', { format: 'csv' }), (e: ApiError) => e.code === 'UNAUTHENTICATED');
    ev.off();
    assert.deepEqual(ev.seen, [UNAUTHENTICATED_EVENT, UNAUTHENTICATED_EVENT]);
  });

  it('401 DEVICE_REVOKED and 403 PASSWORD_CHANGE_REQUIRED fire their events', async () => {
    const ev = events(DEVICE_REVOKED_EVENT, PASSWORD_CHANGE_EVENT);
    replies.push(envelope(401, 'DEVICE_REVOKED'), envelope(403, 'PASSWORD_CHANGE_REQUIRED'));
    await assert.rejects(http.get('/api/kiosk/catalogue'));
    await assert.rejects(http.text('/api/reports/items'));
    ev.off();
    assert.deepEqual(ev.seen, [DEVICE_REVOKED_EVENT, PASSWORD_CHANGE_EVENT]);
  });

  it('403 FORBIDDEN on a write fires the permission message; on a read it is left to the screen', async () => {
    const ev = events(FORBIDDEN_EVENT);
    replies.push(envelope(403, 'FORBIDDEN'), envelope(403, 'FORBIDDEN'), envelope(403, 'FORBIDDEN'), envelope(403, 'FORBIDDEN'));
    await assert.rejects(http.get('/api/audit'), (e: ApiError) => e.code === 'FORBIDDEN');
    await assert.rejects(http.post('/api/orders/x/refunds', {}));
    await assert.rejects(http.patch('/api/settings', {}));
    await assert.rejects(http.delete('/api/products/x'));
    ev.off();
    assert.equal(ev.seen.length, 3);
    assert.equal(describeError(new ApiError('FORBIDDEN', 'x', 403)).message, 'You don’t have permission to do that. Ask an admin.');
  });

  it('401 STEP_UP_REQUIRED asks once and repeats the request with the same Idempotency-Key, CSV too', async () => {
    let asked = 0;
    const off = setStepUpHandler(async () => (asked++, true));
    replies.push(envelope(401, 'STEP_UP_REQUIRED', 'Confirm', { methods: ['password'] }), ok({ order: 1 }));
    const res = await http.post('/api/orders/x/refunds', { amount: 100 }, { idempotencyKey: 'key-1' });
    assert.deepEqual(res, { order: 1 });
    assert.equal(sent.length, 2);
    assert.equal(sent[0]!.headers['Idempotency-Key'], 'key-1');
    assert.equal(sent[1]!.headers['Idempotency-Key'], 'key-1');

    replies.push(envelope(401, 'STEP_UP_REQUIRED'), () => new Response('a,b\r\n', { status: 200, headers: { 'content-disposition': 'attachment; filename="r.csv"' } }));
    assert.deepEqual(await http.text('/api/reports/staff'), { text: 'a,b\r\n', filename: 'r.csv' });
    assert.equal(asked, 2);

    // Asked once only: a second STEP_UP_REQUIRED after confirming is thrown.
    replies.push(envelope(401, 'STEP_UP_REQUIRED'), envelope(401, 'STEP_UP_REQUIRED'));
    await assert.rejects(http.post('/api/users', {}), (e: ApiError) => e.code === 'STEP_UP_REQUIRED');
    off();
  });

  it('409 is a conflict with a Reload offer', async () => {
    replies.push(envelope(409, 'STALE_VERSION', 'Someone else saved this product.'));
    const e = await http.patch('/api/products/x', {}, { ifMatch: 3 }).catch((x: ApiError) => x);
    assert.ok(e instanceof ApiError && e.isConflict);
    assert.equal(sent[0]!.headers['If-Match'], '"3"');
    assert.deepEqual(describeError(e), { title: 'This changed in the meantime', message: 'Someone else saved this product.', reload: true });
  });

  it('400 VALIDATION_FAILED and 422 give field messages by path', async () => {
    const issues = [
      { code: 'custom', path: ['phone'], message: 'Start with + and the country code.' },
      { code: 'custom', path: ['lines', 0, 'qty'], message: 'At least 1.' },
      { code: 'custom', path: ['phone'], message: 'second message for the same field is ignored' },
    ];
    replies.push(envelope(400, 'VALIDATION_FAILED', 'Check the form.', { issues }), envelope(422, 'UNPROCESSABLE', 'Check the form.', { issues }));
    const a = await http.post('/api/users', {}).catch((x: unknown) => x);
    const b = await http.post('/api/users', {}).catch((x: unknown) => x);
    assert.deepEqual(fieldErrors(a), { phone: 'Start with + and the country code.', 'lines.0.qty': 'At least 1.' });
    assert.deepEqual(fieldErrors(b), fieldErrors(a));
    assert.deepEqual(fieldErrors(new ApiError('BOOKING_CONFLICT', 'x', 409, { issues })), {});

    const placed: [string, string][] = [];
    assert.equal(applyFieldErrors(a, ((name: string, err: { message: string }) => placed.push([name, err.message])) as never, ['phone', 'email']), true);
    assert.deepEqual(placed, [['phone', 'Start with + and the country code.']]);
    assert.equal(applyFieldErrors(a, (() => {}) as never, ['email']), false);
  });

  it('429: retryAfterSec from details, else the Retry-After header; a GET with a short wait retries once, a write never does', async () => {
    replies.push(envelope(429, 'RATE_LIMITED', 'Slow down', { retryAfterSec: 120 }));
    const a = (await http.post('/api/kiosk/exit', { pin: '0000' }).catch((x: unknown) => x)) as ApiError;
    assert.equal(a.retryAfterSec, 120);
    assert.equal(describeError(a).message, 'Try again in 2 min.');

    replies.push(envelope(429, 'RATE_LIMITED', 'Slow down', undefined, { 'retry-after': '0' }), ok({ items: [] }));
    assert.deepEqual(await http.get('/api/wishlists'), { items: [] });
    assert.equal(sent.length, 3, 'the GET was sent again once');

    replies.push(envelope(429, 'RATE_LIMITED', 'Slow down', undefined, { 'retry-after': '0' }));
    const c = (await http.post('/api/devices/pair', {}).catch((x: unknown) => x)) as ApiError;
    assert.equal(c.retryAfterSec, 0);
    assert.equal(sent.length, 4, 'the write was not repeated');

    replies.push(envelope(429, 'RATE_LIMITED', 'Slow down', { retryAfterSec: 600 }));
    await assert.rejects(http.get('/api/wishlists/ABC123'), (e: ApiError) => e.retryAfterSec === 600);
    assert.equal(sent.length, 5, 'a long wait is not retried automatically');
  });

  it('checkout sends the Idempotency-Key it is given', async () => {
    replies.push(ok({ sale: null, rental: null }));
    await orders.create({} as never, { idempotencyKey: 'checkout-key-7' });
    assert.equal(sent[0]!.url, '/api/orders');
    assert.equal(sent[0]!.method, 'POST');
    assert.equal(sent[0]!.headers['Idempotency-Key'], 'checkout-key-7');
  });

  it('no response at all is NETWORK; a non-JSON error keeps its status', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('offline');
    }) as typeof fetch;
    await assert.rejects(http.get('/api/health'), (e: ApiError) => e.code === 'NETWORK' && e.status === 0);
    globalThis.fetch = (async () => new Response('<html>Bad gateway</html>', { status: 502 })) as typeof fetch;
    await assert.rejects(http.get('/api/health'), (e: ApiError) => e.code === 'INTERNAL' && e.status === 502);
  });
});
