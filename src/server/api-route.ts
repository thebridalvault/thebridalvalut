import 'server-only';
import { randomUUID } from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import { z } from 'zod';
import { ANONYMOUS, principalOf, type Actor } from './actor';
import { writeAudit, type AuditEntry } from './audit';
import { safeEqual, verifyMetaSignature } from './crypto';
import { connectDb } from './db';
import { env, EnvError } from './env';
import { ApiFailure, failures, isApiFailure } from './errors';
import { abandonIdempotent, beginIdempotent, completeIdempotent, parseIdempotencyKey } from './idempotency';
import { can, PASSWORD_CHANGE_EXEMPT, STEP_UP_WINDOW_MS, type Permission } from './permissions';
import { currentTrace, errorText, log, routeLabel, withRequestId } from './log';
import { enforce, type RateRule } from './rate-limit';
import { getClientIp, getUserAgent } from './request';
import { resolveDevice, resolveSession, readCookie, DEVICE_COOKIE } from './session';

/*
 * Every route handler is `export const POST = apiRoute({ … }, handler)` (D-234,
 * docs/backend/api-contract.md §1.1). Order: request id → maintenance → origin → body size →
 * database → auth → first-sign-in password gate → permission → step-up (always-on) → parse → rate
 * limit → step-up (per request) → idempotency → handler → stored replay → error envelope. A route without apiRoute fails
 * src/server/routes.server-test.ts.
 */

/**
 * `webhook`: Meta's WhatsApp webhook. The caller is proven by X-Hub-Signature-256, an HMAC of the
 * exact bytes sent keyed with WHATSAPP_APP_SECRET, checked before the body is parsed; like cron it
 * is server to server, so the browser Origin check doesn't apply (docs/whatsapp/plan.md §8).
 */
export type AuthKind = 'session' | 'device' | 'session_or_device' | 'public' | 'cron' | 'webhook';

type Schema = z.ZodType;
type Out<S> = S extends z.ZodType ? z.output<S> : undefined;

export interface RouteOptions<B extends Schema | undefined, Q extends Schema | undefined, P extends Schema | undefined> {
  permission: Permission;
  auth: AuthKind;
  body?: B;
  query?: Q;
  params?: P;
  /** Requires an Idempotency-Key and replays the stored response (money-moving POSTs); a function decides per request (a `dryRun` quote needs none). */
  idempotent?: boolean | ((input: { body: Out<B>; query: Out<Q> }) => boolean);
  /** Needs a step-up within STEP_UP_WINDOW_MS (5 minutes, D-273); a function decides per request (e.g. only when a role changes). */
  stepUp?: boolean | ((input: { body: Out<B>; query: Out<Q> }) => boolean);
  /** Counted after parsing; `email` reads `body.email`. */
  rateLimit?: { key: 'ip' | 'user' | 'device' | 'email'; limit: number; windowSec: number; name?: string };
  /** Default 100 KB. */
  maxBodyBytes?: number;
}

export interface RouteContext<B, Q, P> {
  req: Request;
  actor: Actor;
  body: B;
  query: Q;
  params: P;
  requestId: string;
  /** Set on idempotent routes: store it on what the handler creates (e.g. Order.idempotencyKey). */
  idempotencyKey?: string;
  /** Client IP ('unknown' unless TRUST_PROXY) and user agent, for audit rows and session records. */
  ip: string;
  userAgent?: string;
  /**
   * Writes an AuditLog row as this actor, with the request's id, IP hash and user agent. Pass the
   * transaction's session (the row then commits or aborts with the change), or `critical: true`
   * to fail the request when the row can't be written; otherwise it is best effort.
   */
  audit: (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;
}

/** A JSON answer with a status other than 200 (e.g. 201, 202, 204). */
export class JsonResult {
  constructor(
    readonly body: unknown,
    readonly status = 200,
    readonly headers: Record<string, string> = {}
  ) {}
}
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new JsonResult(body, status, headers);
export const noContent = () => new JsonResult(null, 204);

type NextCtx = { params?: Promise<Record<string, string | string[]>> | Record<string, string | string[]> };

const DEFAULT_MAX_BODY = 100 * 1024;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function issuesFailure(issues: z.core.$ZodIssue[]) {
  return new ApiFailure('VALIDATION_FAILED', issues[0]?.message ?? 'Check the details and try again.', { issues });
}

function parseWith<S extends Schema>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw issuesFailure(r.error.issues);
  return r.data;
}

function queryObject(url: URL): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of url.searchParams) {
    const prev = out[k];
    out[k] = prev === undefined ? v : Array.isArray(prev) ? [...prev, v] : [prev, v];
  }
  return out;
}

/**
 * CSRF (security.md §11): a state-changing request must come from the app's own pages. The
 * browser's Sec-Fetch-Site, when sent, must be same-origin, and Origin must be the app's origin
 * (APP_URL; outside production also the origin the request arrived on, for LAN tablets in dev).
 * Browsers send Origin on every non-GET fetch, so a request without one is refused.
 */
function checkOrigin(req: Request, url: URL) {
  const site = req.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin') throw failures.badOrigin();
  const { APP_URL, NODE_ENV } = env();
  const allowed = new Set<string>();
  if (APP_URL) allowed.add(APP_URL);
  if (NODE_ENV !== 'production' || !APP_URL) allowed.add(url.origin);
  const origin = req.headers.get('origin');
  if (!origin || !allowed.has(origin)) throw failures.badOrigin();
}

/** JSON.parse that drops prototype-polluting keys before anything sees the object. */
const POISON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const safeJsonParse = (text: string): unknown => JSON.parse(text, (k, v: unknown) => (POISON_KEYS.has(k) ? undefined : v));

async function readText(req: Request, max: number): Promise<string> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > max) throw failures.tooLarge(max);
  const text = await req.text();
  if (Buffer.byteLength(text) > max) throw failures.tooLarge(max);
  return text;
}

function parseBody(req: Request, text: string): unknown {
  if (!text) return undefined;
  const type = req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') {
    throw new ApiFailure('VALIDATION_FAILED', 'Send the request as JSON.', { issues: [{ code: 'custom', path: ['headers', 'content-type'], message: 'Use application/json.' }] }, 415);
  }
  try {
    return safeJsonParse(text);
  } catch {
    throw new ApiFailure('VALIDATION_FAILED', 'The request body isn’t valid JSON.', { issues: [{ code: 'custom', path: [], message: 'Invalid JSON.' }] });
  }
}

async function authenticate(req: Request, kind: AuthKind, rawText?: string): Promise<Actor> {
  switch (kind) {
    case 'public':
      return ANONYMOUS;
    case 'session': {
      const user = await resolveSession(req);
      if (!user) throw failures.unauthenticated();
      return user;
    }
    case 'device': {
      const device = await resolveDevice(req);
      if (!device) throw failures.deviceRevoked();
      return device;
    }
    case 'session_or_device': {
      // A paired tablet acts as the device even if someone is also signed in on it; else an Admin previewing.
      const device = await resolveDevice(req);
      if (device) return device;
      const user = await resolveSession(req);
      if (user) return user;
      // Kiosk screens send unpaired or revoked tablets back to pairing.
      throw readCookie(req, DEVICE_COOKIE) || !req.headers.get('cookie') ? failures.deviceRevoked() : failures.unauthenticated();
    }
    case 'cron': {
      const secret = env().CRON_SECRET;
      const header = req.headers.get('authorization') ?? '';
      if (!secret || !safeEqual(header, `Bearer ${secret}`)) throw failures.unauthenticated();
      return { type: 'cron' };
    }
    case 'webhook': {
      const secret = env().WHATSAPP_APP_SECRET;
      if (!secret || !verifyMetaSignature(rawText ?? '', req.headers.get('x-hub-signature-256'), secret)) {
        log('warn', 'webhook.invalid_signature', { configured: Boolean(secret) });
        throw failures.unauthenticated();
      }
      return { type: 'webhook' };
    }
  }
}

function errorResponse(e: unknown, requestId: string): { status: number; body: unknown; retryAfter?: number } {
  if (isApiFailure(e)) {
    const retry = typeof e.details?.retryAfterSec === 'number' ? e.details.retryAfterSec : undefined;
    return { status: e.status, body: { error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) } }, retryAfter: retry };
  }
  if (e instanceof z.ZodError) {
    const f = issuesFailure(e.issues);
    return { status: f.status, body: { error: { code: f.code, message: f.message, details: f.details } } };
  }
  const mapped = mongooseFailure(e);
  if (mapped) return { status: mapped.status, body: { error: { code: mapped.code, message: mapped.message, ...(mapped.details ? { details: mapped.details } : {}) } } };
  const unavailable = e instanceof EnvError || (e instanceof Error && /MongooseServerSelectionError|MongoNetworkError|MongoServerSelectionError/.test(e.name));
  if (unavailable) {
    log('error', 'http.error', { error: e instanceof Error ? errorText(e) : 'unavailable' });
    const f = failures.unavailable();
    return { status: f.status, body: { error: { code: f.code, message: f.message, details: f.details } }, retryAfter: 30 };
  }
  log('error', 'http.error', { error: errorText(e), stack: e instanceof Error ? e.stack : undefined });
  return { status: 500, body: { error: { code: 'INTERNAL', message: 'Something went wrong on our side. Try again in a moment.', details: { requestId } } } };
}

/**
 * Database errors a handler didn't map itself. Only paths and fixed sentences reach the client,
 * never the driver's message (it can echo values).
 */
function mongooseFailure(e: unknown): ApiFailure | null {
  if (e instanceof mongoose.Error.ValidationError) {
    const issues = Object.keys(e.errors).map((path) => ({ code: 'custom', path: path.split('.'), message: 'This value isn’t valid.' }));
    return new ApiFailure('VALIDATION_FAILED', 'Check the details and try again.', { issues });
  }
  if (e instanceof mongoose.Error.CastError) {
    return new ApiFailure('VALIDATION_FAILED', 'That id or value isn’t valid.', { issues: [{ code: 'custom', path: [e.path], message: 'This value isn’t valid.' }] });
  }
  if ((e as { code?: number } | null)?.code === 11000) return new ApiFailure('CONFLICT', 'That already exists.');
  return null;
}

/** Vercel's id when it sent one we can trust the shape of (it lands in every log line), else our own. */
function requestIdOf(req: Request): string {
  const given = req.headers.get('x-vercel-id');
  return given && /^[A-Za-z0-9:_-]{1,128}$/.test(given) ? given : randomUUID();
}

function respond(status: number, body: unknown, requestId: string, extra: Record<string, string> = {}): Response {
  const headers = new Headers({ 'x-request-id': requestId, 'cache-control': 'no-store', ...extra });
  if (status === 204 || body === null || body === undefined) return new Response(null, { status: status === 200 ? 204 : status, headers });
  headers.set('content-type', 'application/json; charset=utf-8');
  // ASVS 14.4.2 (B8): an API answer opened as a page downloads instead of rendering.
  if (!headers.has('content-disposition')) headers.set('content-disposition', 'attachment; filename="api.json"');
  return new Response(JSON.stringify(body), { status, headers });
}

export function apiRoute<B extends Schema | undefined = undefined, Q extends Schema | undefined = undefined, P extends Schema | undefined = undefined>(
  opts: RouteOptions<B, Q, P>,
  handler: (ctx: RouteContext<Out<B>, Out<Q>, Out<P>>) => Promise<unknown>
) {
  const route = (req: Request, nextCtx?: NextCtx): Promise<Response> => {
    const requestId = requestIdOf(req);
    return withRequestId(requestId, () => run(req, nextCtx, requestId));
  };
  const run = async (req: Request, nextCtx: NextCtx | undefined, requestId: string): Promise<Response> => {
    const started = Date.now();
    const url = new URL(req.url);
    let actor: Actor = ANONYMOUS;
    let status = 500;
    let code: string | undefined;
    let idemId: string | undefined;
    let rawParams: Record<string, string | string[]> = {};
    let authMs: number | undefined;
    let res: Response | undefined;
    try {
      rawParams = nextCtx?.params ? await nextCtx.params : {};
      if (process.env.MAINTENANCE_MODE === '1' && url.pathname !== '/api/health') throw failures.unavailable(300);
      if (!SAFE_METHODS.has(req.method) && opts.auth !== 'cron' && opts.auth !== 'webhook') checkOrigin(req, url);
      const rawText = SAFE_METHODS.has(req.method) ? undefined : await readText(req, opts.maxBodyBytes ?? DEFAULT_MAX_BODY);
      // A webhook's signature covers the bytes as sent, so its body is parsed only after the check.
      let rawBody = rawText === undefined || opts.auth === 'webhook' ? undefined : parseBody(req, rawText);

      await connectDb();
      const authStarted = performance.now();
      actor = await authenticate(req, opts.auth, rawText);
      if (opts.auth === 'webhook' && rawText !== undefined) rawBody = parseBody(req, rawText);
      authMs = performance.now() - authStarted;

      if (actor.type === 'user' && actor.mustChangePassword && !PASSWORD_CHANGE_EXEMPT.has(opts.permission)) throw failures.passwordChangeRequired();
      if (!can(principalOf(actor), opts.permission)) {
        if (actor.type !== 'anonymous') {
          const route = routeLabel(url.pathname, rawParams);
          log('warn', 'authz.denied', { permission: opts.permission, method: req.method, route, actorType: actor.type, actorRole: actor.type === 'user' ? actor.role : undefined });
          await writeAudit(actor, { action: 'access.denied', outcome: 'denied', entity: 'permission', entityId: opts.permission, meta: { method: req.method, route } }, { requestId, ip: getClientIp(req), userAgent: getUserAgent(req) });
        }
        throw failures.forbidden([opts.permission]);
      }

      const requireStepUp = () => {
        if (actor.type !== 'user') throw failures.forbidden([opts.permission]);
        if (!actor.stepUpAt || Date.now() - actor.stepUpAt > STEP_UP_WINDOW_MS) throw failures.stepUpRequired(['password']);
      };
      // A route that always needs one says so before anything about the request is looked at.
      if (opts.stepUp === true) requireStepUp();

      const params = (opts.params ? parseWith(opts.params, rawParams) : undefined) as Out<P>;
      const query = (opts.query ? parseWith(opts.query, queryObject(url)) : undefined) as Out<Q>;
      const body = (opts.body ? parseWith(opts.body, rawBody ?? {}) : undefined) as Out<B>;

      if (opts.rateLimit) {
        const r = opts.rateLimit;
        const subject =
          r.key === 'ip' ? getClientIp(req) : r.key === 'email' ? String((body as { email?: unknown } | undefined)?.email ?? '').toLowerCase() : actor.type === 'user' || actor.type === 'device' ? actor.id : getClientIp(req);
        const rule: RateRule = { name: r.name ?? `${req.method} ${url.pathname.replace(/[0-9a-f]{24}/g, ':id')}:${r.key}`, limit: r.limit, windowSec: r.windowSec };
        await enforce(rule, subject);
      }

      if (typeof opts.stepUp === 'function' && opts.stepUp({ body, query })) requireStepUp();

      let idempotencyKey: string | undefined;
      if (typeof opts.idempotent === 'function' ? opts.idempotent({ body, query }) : opts.idempotent) {
        idempotencyKey = parseIdempotencyKey(req.headers.get('idempotency-key'));
        const who = actor.type === 'user' || actor.type === 'device' ? `${actor.type}:${actor.id}` : actor.type;
        const begun = await beginIdempotent({ actor: who, route: `${req.method} ${url.pathname}`, key: idempotencyKey }, rawBody ?? null);
        if (begun.kind === 'replay') {
          status = begun.status;
          return (res = respond(begun.status, begun.body, requestId, { 'idempotent-replayed': 'true' }));
        }
        idemId = begun.id;
      }

      const ip = getClientIp(req);
      const userAgent = getUserAgent(req);
      const ctx: RouteContext<Out<B>, Out<Q>, Out<P>> = {
        req,
        actor,
        body,
        query,
        params,
        requestId,
        idempotencyKey,
        ip,
        userAgent,
        audit: (entry, o = {}) => writeAudit(actor, entry, { ...o, requestId, ip, userAgent }),
      };
      const result = await handler(ctx);

      if (result instanceof Response) {
        if (idemId) throw new Error('Idempotent routes must return data or json(), not a Response.');
        status = result.status;
        result.headers.set('x-request-id', requestId);
        if (!result.headers.has('cache-control')) result.headers.set('cache-control', 'no-store');
        return (res = result);
      }
      const out = result instanceof JsonResult ? result : new JsonResult(result ?? null, result === undefined || result === null ? 204 : 200);
      status = out.status;
      if (idemId) await completeIdempotent(idemId, out.status, out.body);
      return (res = respond(out.status, out.body, requestId, out.headers));
    } catch (e) {
      if (idemId) await abandonIdempotent(idemId).catch(() => undefined);
      const r = errorResponse(e, requestId);
      status = r.status;
      code = (r.body as { error?: { code?: string } }).error?.code;
      return (res = respond(r.status, r.body, requestId, r.retryAfter ? { 'retry-after': String(r.retryAfter) } : {}));
    } finally {
      // PERF_TRACE=1 (docs/performance): where the time went, readable in the browser's Network panel.
      const trace = currentTrace();
      if (trace && res) {
        const ms = (n: number | undefined) => (n ?? 0).toFixed(1);
        res.headers.set('server-timing', `auth;dur=${ms(authMs)}, db;dur=${ms(trace.dbMs)};desc="${trace.db} queries", total;dur=${Date.now() - started}`);
      }
      // One structured line per request (the 5xx-rate and latency alerts read it); never bodies, query strings, tokens or personal data.
      log(status >= 500 ? 'error' : 'info', 'http.request', {
        method: req.method,
        route: routeLabel(url.pathname, rawParams),
        status,
        code,
        ms: Date.now() - started,
        actorType: actor.type,
        actorId: actor.type === 'user' || actor.type === 'device' ? actor.id : undefined,
        ...(trace ? { authMs: Math.round(authMs ?? 0), db: trace.db, dbMs: Math.round(trace.dbMs) } : {}),
      });
    }
  };
  // Markers for the "every route uses apiRoute" test and the generated permission matrix (B8).
  return Object.assign(route, { __apiRoute: true as const, permission: opts.permission, auth: opts.auth, stepUp: typeof opts.stepUp === 'function' ? ('conditional' as const) : Boolean(opts.stepUp) });
}
