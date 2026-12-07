import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { after, before, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { KioskDevice } from '@/models/KioskDevice';
import { User } from '@/models/User';
import type { UserActor } from './actor';
import type { AuthKind } from './api-route';
import { randomToken, sha256 } from './crypto';
import { resetEnvCache } from './env';
import { can, PASSWORD_CHANGE_EXEMPT, type Permission, type Principal } from './permissions';
import { startTestDb } from './test/mongo';
import { admin, read, request, staff, useTestSessions } from './test/requests';

/*
 * B8: the permission matrix generated from every route file, so a new route is covered the day it
 * lands. Each exported handler declares its permission and auth kind (apiRoute's markers); the
 * expected answer for each caller comes from the role matrix (src/lib/auth/permissions.ts):
 *   signed out                       → 401 (UNAUTHENTICATED or DEVICE_REVOKED)
 *   a caller whose role lacks it     → 403 FORBIDDEN naming that permission
 *   a caller whose role holds it     → past the guard: no 401/403 from it, and never a 5xx on an
 *                                      empty or junk request; a GET with no path params answers 2xx
 * plus: a kiosk cookie is not a session, a session is not a kiosk, only the cron secret runs jobs,
 * a first-sign-in session reaches only session:self routes, and step-up routes refuse without one.
 * Real fixtures and 2xx paths for the rest are in the phase suites (b1–b7).
 * The declarations themselves are pinned in docs/backend/route-matrix.md: changing a route's
 * permission, auth or step-up fails here until that table changes with it (UPDATE_ROUTE_MATRIX=1
 * npm run test:server rewrites it), so the change is visible in review.
 */

const API_DIR = join(process.cwd(), 'src/app/api');
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const CRON_SECRET = 'b8-cron-secret-'.padEnd(40, 'x');
/** Dev-only routes: the local storage stand-in (D-284), not apiRoute, 404 in production. */
const DEV = 'dev' + sep;

type Handler = ((req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>) & {
  __apiRoute?: true;
  permission?: Permission;
  auth?: AuthKind;
  stepUp?: boolean | 'conditional';
};

interface RouteCase {
  name: string;
  method: (typeof METHODS)[number];
  path: string;
  params: Record<string, string>;
  handler: Handler;
}

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return routeFiles(p);
    return name === 'route.ts' ? [p] : [];
  });
}

/** A value for each dynamic segment that passes the guard's position in the pipeline (params are parsed after it). */
function paramValue(name: string): string {
  if (/id$/i.test(name)) return new mongoose.Types.ObjectId().toHexString();
  if (name === 'token') return randomToken(32);
  if (name === 'code') return 'HJKMNP';
  if (name === 'name') return 'revenue';
  if (name === 'template') return 'invoice';
  return 'x';
}

async function loadRoutes(): Promise<RouteCase[]> {
  const cases: RouteCase[] = [];
  for (const file of routeFiles(API_DIR)) {
    const rel = relative(API_DIR, file);
    if (rel.startsWith(DEV)) continue;
    const segments = rel.split(sep).slice(0, -1);
    const params: Record<string, string> = {};
    const path =
      '/api/' +
      segments
        .map((s) => {
          const m = /^\[(\w+)\]$/.exec(s);
          if (!m) return s;
          params[m[1]!] = paramValue(m[1]!);
          return params[m[1]!];
        })
        .join('/');
    const mod = (await import(file)) as Record<string, unknown>;
    for (const method of METHODS) {
      const handler = mod[method] as Handler | undefined;
      if (!handler) continue;
      assert.ok(handler.__apiRoute && handler.permission && handler.auth, `${method} ${rel} is not built with apiRoute()`);
      cases.push({ name: `${method} /api/${segments.join('/')}`, method, path, params, handler });
    }
  }
  return cases;
}

const MATRIX_DOC = join(process.cwd(), 'docs/backend/route-matrix.md');
const CALLERS = ['anonymous', 'staff', 'admin', 'device', 'cron'] as const;

function matrixDoc(cases: RouteCase[]): string {
  const cell = (r: RouteCase, who: (typeof CALLERS)[number]) => {
    const e = expected(r, who);
    return e === 'pass' ? '✓' : String(e);
  };
  const rows = [...cases]
    .sort((a, b) => a.name.split(' ')[1]!.localeCompare(b.name.split(' ')[1]!) || a.method.localeCompare(b.method))
    .map((r) => `| ${r.method} | \`${r.name.split(' ')[1]}\` | ${r.handler.auth} | \`${r.handler.permission}\` | ${r.handler.stepUp === true ? 'always' : r.handler.stepUp === 'conditional' ? 'sometimes' : ''} | ${CALLERS.map((c) => cell(r, c)).join(' | ')} |`);
  return [
    '# Route permission matrix (generated)',
    '',
    'Generated from every `src/app/api/**/route.ts` by `src/server/b8-matrix.server-test.ts`, which also calls each route as each caller and checks the answer. Do not edit by hand: `UPDATE_ROUTE_MATRIX=1 npm run test:server`, then review the diff. ✓ = past the guard (the handler decides), 401 = not signed in / not a paired kiosk / not the cron secret, 403 = `FORBIDDEN` for that permission. Staff and Admin need `PASSWORD_CHANGE_REQUIRED` cleared first on every route but `session:self` ones; "always" step-up routes answer `401 STEP_UP_REQUIRED` without a password re-entry in the last 5 minutes, "sometimes" ones only for some bodies (permissions.md §3). `webhook` routes are Meta’s WhatsApp webhook: only a request signed with the app secret (X-Hub-Signature-256) gets past the guard, so every caller here is 401. The dev-only `/api/dev/storage` route (the local Cloudinary stand-in, 404 in production) is excluded.',
    '',
    `${cases.length} handlers.`,
    '',
    '| Method | Route | Auth | Permission | Step-up | Signed out | Staff | Admin | Kiosk | Cron |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}

const GUARD_CODES = new Set(['UNAUTHENTICATED', 'DEVICE_REVOKED', 'PASSWORD_CHANGE_REQUIRED', 'STEP_UP_REQUIRED']);

type Caller = 'anonymous' | 'staff' | 'admin' | 'device' | 'cron';

let db: Awaited<ReturnType<typeof startTestDb>>;
let deviceToken = '';
let routes: RouteCase[] = [];

const steppedUp = (u: UserActor): UserActor => ({ ...u, stepUpAt: Date.now() });

async function call(r: RouteCase, who: Caller, opts: { user?: UserActor } = {}) {
  const headers: Record<string, string> = {};
  if (who === 'device') headers.cookie = `tbv_device=${deviceToken}`;
  if (who === 'cron') headers.authorization = `Bearer ${CRON_SECRET}`;
  const user = opts.user ?? (who === 'staff' ? steppedUp(staff) : who === 'admin' ? steppedUp(admin) : undefined);
  const req = request(r.path, { method: r.method, user, headers, body: r.method === 'GET' ? undefined : {} });
  return read(await r.handler(req, { params: Promise.resolve(r.params) }));
}

/** What the guard must answer this caller for this route: 'pass', 401 or 403. */
function expected(r: RouteCase, who: Caller): 'pass' | 401 | 403 {
  const auth = r.handler.auth!;
  const permission = r.handler.permission!;
  const principal: Principal = who;
  const authenticates =
    auth === 'public' ||
    (auth === 'session' && (who === 'staff' || who === 'admin')) ||
    (auth === 'device' && who === 'device') ||
    (auth === 'session_or_device' && (who === 'staff' || who === 'admin' || who === 'device')) ||
    (auth === 'cron' && who === 'cron');
  if (!authenticates) return 401;
  return can(auth === 'public' ? 'anonymous' : principal, permission) ? 'pass' : 403;
}

function assertGuard(r: RouteCase, who: Caller, res: { status: number; body: any }) {
  const want = expected(r, who);
  const code = res.body?.error?.code;
  const label = `${r.name} as ${who}: got ${res.status} ${code ?? ''}`;
  if (want === 401) {
    assert.equal(res.status, 401, label);
    assert.ok(code === 'UNAUTHENTICATED' || code === 'DEVICE_REVOKED', label);
  } else if (want === 403) {
    assert.equal(res.status, 403, label);
    assert.equal(code, 'FORBIDDEN', label);
    assert.deepEqual(res.body.error.details?.required, [r.handler.permission], label);
  } else {
    assert.ok(!(res.status === 403 && code === 'FORBIDDEN' && res.body.error.details?.required?.[0] === r.handler.permission), `${label}: refused its own permission`);
    if (r.handler.auth !== 'public') assert.ok(!GUARD_CODES.has(code), label);
    assert.ok(res.status < 500, `${label}: a junk request must not crash the route`);
  }
}

before(async () => {
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  process.env.HASH_PEPPER = 'b8-test-pepper-'.padEnd(40, 'x');
  process.env.CRON_SECRET = CRON_SECRET;
  process.env.AUTH_SECRET = 'b8-auth-secret-'.padEnd(40, 'x');
  resetEnvCache();
  db = await startTestDb();
  useTestSessions();
  // The test sessions' people exist, so handlers that read their own row (GET /api/me) answer for real.
  for (const [u, name] of [[staff, 'Priya Sharma'], [admin, 'Meera Krishnan']] as const) {
    await User.create({ _id: u.id, name, email: `${u.role}@matrix.test`, role: u.role, status: 'active', passwordHash: 'x', passwordChangedAt: new Date() });
  }
  deviceToken = randomToken(32);
  await KioskDevice.create({ name: 'Matrix tablet', deviceTokenHash: sha256(deviceToken), pairedAt: new Date(), createdBy: new mongoose.Types.ObjectId(admin.id) });
  routes = await loadRoutes();
});
after(async () => {
  await db.stop();
  for (const k of ['DATA_ENCRYPTION_KEY', 'HASH_PEPPER', 'CRON_SECRET', 'AUTH_SECRET']) delete process.env[k];
  resetEnvCache();
});

describe('generated permission matrix: every route × every caller', () => {
  test('every declared permission, auth kind and step-up matches docs/backend/route-matrix.md', () => {
    const want = matrixDoc(routes);
    if (process.env.UPDATE_ROUTE_MATRIX === '1') writeFileSync(MATRIX_DOC, want);
    let have = '';
    try {
      have = readFileSync(MATRIX_DOC, 'utf8');
    } catch {
      // missing: fails below
    }
    assert.equal(have, want, 'A route’s permission, auth or step-up changed: run UPDATE_ROUTE_MATRIX=1 npm run test:server and review the table diff.');
  });

  test('covers every route file (at least the 90 known handlers)', () => {
    assert.ok(routes.length >= 90, `found ${routes.length}`);
    assert.ok(routes.some((r) => r.name === 'GET /api/health'));
  });

  test('signed out → 401 on every non-public route; public routes never answer with the guard', async () => {
    for (const r of routes) assertGuard(r, 'anonymous', await call(r, 'anonymous'));
  });

  test('Staff: 403 without the permission, past the guard with it', async () => {
    for (const r of routes) assertGuard(r, 'staff', await call(r, 'staff'));
  });

  test('Admin: past the guard on every session route, 403 only on device- or cron-only permissions', async () => {
    for (const r of routes) assertGuard(r, 'admin', await call(r, 'admin'));
  });

  test('a paired kiosk: only kiosk routes; a kiosk cookie is never a session', async () => {
    for (const r of routes) assertGuard(r, 'device', await call(r, 'device'));
  });

  test('the cron secret: only cron routes, and an Admin session is not the cron secret', async () => {
    for (const r of routes) assertGuard(r, 'cron', await call(r, 'cron'));
  });

  test('right role, GET without path params: a real 2xx answer', async () => {
    // Reads that need a query (dates, a search term) answer 400 for an empty one; that is the contract.
    const NEEDS_QUERY = new Set(['GET /api/products/labels']);
    // Meta's webhook handshake refuses a request without the right verify token (docs/whatsapp).
    const HANDSHAKE = new Set(['GET /api/webhooks/whatsapp']);
    for (const r of routes.filter((x) => x.method === 'GET' && !Object.keys(x.params).length && x.handler.auth !== 'cron')) {
      const who: Caller = r.handler.auth === 'device' ? 'device' : can('staff', r.handler.permission!) ? 'staff' : r.handler.auth === 'public' ? 'anonymous' : 'admin';
      const res = await call(r, who);
      if (NEEDS_QUERY.has(r.name)) assert.equal(res.status, 400, r.name);
      else if (HANDSHAKE.has(r.name)) assert.equal(res.status, 403, r.name);
      else assert.ok(res.status >= 200 && res.status < 300, `${r.name} as ${who}: ${res.status} ${JSON.stringify(res.body).slice(0, 200)}`);
    }
  });

  test('a first-sign-in session (password not changed yet) reaches only session:self routes', async () => {
    for (const r of routes.filter((x) => x.handler.auth === 'session')) {
      const res = await call(r, 'admin', { user: { ...steppedUp(admin), mustChangePassword: true } });
      const exempt = PASSWORD_CHANGE_EXEMPT.has(r.handler.permission!);
      if (exempt) assert.notEqual(res.body?.error?.code, 'PASSWORD_CHANGE_REQUIRED', r.name);
      else assert.deepEqual([res.status, res.body?.error?.code], [403, 'PASSWORD_CHANGE_REQUIRED'], r.name);
    }
  });

  test('routes that always need a step-up refuse an Admin without a recent one', async () => {
    const stepUp = routes.filter((r) => r.handler.stepUp === true);
    assert.ok(stepUp.length >= 5, `found ${stepUp.length}`);
    for (const r of stepUp) {
      const stale = await call(r, 'admin', { user: { ...admin, stepUpAt: Date.now() - 6 * 60_000 } });
      assert.deepEqual([stale.status, stale.body?.error?.code], [401, 'STEP_UP_REQUIRED'], r.name);
    }
  });
});
