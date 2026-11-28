import { ApiError } from './errors';

/*
 * Live transport: JSON over fetch to the route handlers in api-contract.md §3.
 * Only services call this; screens never call fetch directly (CLAUDE.md).
 */

/** Fired when a handler answers 401 UNAUTHENTICATED: SessionProvider re-checks the session (session-expired modal). */
export const UNAUTHENTICATED_EVENT = 'tbv:unauthenticated';
const announceUnauthenticated = () => typeof window !== 'undefined' && window.dispatchEvent(new Event(UNAUTHENTICATED_EVENT));

/** Fired on 401 DEVICE_REVOKED: the kiosk session sends the tablet to pairing (K-01, gap G-06). */
export const DEVICE_REVOKED_EVENT = 'tbv:device-revoked';

/** Where a first sign-in goes until it has changed its password (D-343). */
export const PASSWORD_CHANGE_PATH = '/account/security?first=1';
/** Fired on 403 PASSWORD_CHANGE_REQUIRED: SessionProvider routes to PASSWORD_CHANGE_PATH. */
export const PASSWORD_CHANGE_EVENT = 'tbv:password-change';

/**
 * Fired on 403 FORBIDDEN for a write (POST, PATCH, DELETE): the shells' ForbiddenNotice shows one
 * permission message. A GET that is refused leaves it to the screen (its 403 panel).
 */
export const FORBIDDEN_EVENT = 'tbv:forbidden';

/** 429: a GET whose wait is this short is sent again once by itself; anything else shows the wait. */
export const AUTO_RETRY_MAX_SEC = 10;

/**
 * Gap G-03: on 401 STEP_UP_REQUIRED the shells' StepUpDialog asks for the password;
 * when it resolves true the request is sent again once, unchanged (same Idempotency-Key).
 */
export type StepUpHandler = (methods: string[]) => Promise<boolean>;
let stepUpHandler: StepUpHandler | null = null;

export function setStepUpHandler(handler: StepUpHandler): () => void {
  stepUpHandler = handler;
  return () => {
    if (stepUpHandler === handler) stepUpHandler = null;
  };
}

/** Flat query object; undefined, null and empty values are dropped. */
type Query = object;

interface RequestOptions {
  query?: Query;
  body?: unknown;
  /** Money-moving POSTs (api-contract §1). */
  idempotencyKey?: string;
  /** Optimistic lock: the version the screen edited (products, B3). */
  ifMatch?: number;
  /** A background poll: the server reads the session without counting it as activity (security.md §16). */
  background?: boolean;
  /** Accept header (CSV exports ask for text/csv). */
  accept?: string;
}

type ErrorBody = { error?: { code: string; message: string; details?: Record<string, unknown> } } | null;

function toQueryString(query?: Query): string {
  if (!query) return '';
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query) as [string, unknown][]) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : '';
}

const emit = (name: string, detail?: unknown) => typeof window !== 'undefined' && window.dispatchEvent(new CustomEvent(name, { detail }));
const wait = (sec: number) => new Promise((r) => setTimeout(r, sec * 1000));

/** Retry-After as seconds (delta form; an HTTP date counts from now). */
function retryAfterHeader(res: Response): number | undefined {
  const raw = res.headers.get('retry-after');
  if (!raw) return undefined;
  const sec = /^\d+$/.test(raw.trim()) ? Number(raw) : Math.ceil((Date.parse(raw) - Date.now()) / 1000);
  return Number.isFinite(sec) && sec >= 0 ? sec : undefined;
}

/** The one error path for every request (JSON and CSV): the envelope as an ApiError, plus the app-wide events. */
async function toFailure(res: Response, method: string): Promise<ApiError> {
  const err = ((await res.json().catch(() => null)) as ErrorBody)?.error;
  const code = err?.code ?? (res.status === 429 ? 'RATE_LIMITED' : 'INTERNAL');
  let details = err?.details;
  if (res.status === 429) {
    const sec = typeof details?.retryAfterSec === 'number' ? details.retryAfterSec : retryAfterHeader(res);
    if (sec !== undefined) details = { ...details, retryAfterSec: sec };
  }
  if (res.status === 401 && code === 'UNAUTHENTICATED') announceUnauthenticated();
  if (res.status === 401 && code === 'DEVICE_REVOKED') emit(DEVICE_REVOKED_EVENT);
  if (res.status === 403 && code === 'PASSWORD_CHANGE_REQUIRED') emit(PASSWORD_CHANGE_EVENT);
  if (res.status === 403 && code === 'FORBIDDEN' && method !== 'GET') emit(FORBIDDEN_EVENT, { message: err?.message });
  const fallback = res.status === 429 ? 'Too many attempts. Wait a moment and try again.' : 'Something went wrong on our side. Try again in a moment.';
  return new ApiError(code, err?.message ?? fallback, res.status, details);
}

/**
 * Sends one request and returns the response when it is ok. On 401 STEP_UP_REQUIRED it asks once
 * and repeats the request unchanged (same Idempotency-Key); on 429 a GET with a short wait is
 * repeated once after it. Anything else that isn't ok throws the ApiError from toFailure().
 */
async function send(method: string, path: string, opts: RequestOptions, attempt = { stepUp: false, rateLimit: false }): Promise<Response> {
  const { query, body, idempotencyKey, ifMatch, background, accept = 'application/json' } = opts;
  let res: Response;
  try {
    res = await fetch(`${path}${toQueryString(query)}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: accept,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        ...(ifMatch !== undefined ? { 'If-Match': `"${ifMatch}"` } : {}),
        ...(background ? { 'X-TBV-Background': '1' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('NETWORK', 'We couldn’t reach the server. Check the connection and try again.');
  }
  if (res.ok) return res;
  const failure = await toFailure(res, method);
  if (failure.status === 401 && failure.code === 'STEP_UP_REQUIRED' && stepUpHandler && !attempt.stepUp) {
    const methods = Array.isArray(failure.details?.methods) ? (failure.details.methods as string[]) : ['password'];
    if (await stepUpHandler(methods)) return send(method, path, opts, { ...attempt, stepUp: true });
  }
  const sec = failure.retryAfterSec;
  if (failure.status === 429 && method === 'GET' && !attempt.rateLimit && sec !== undefined && sec <= AUTO_RETRY_MAX_SEC) {
    await wait(sec);
    return send(method, path, opts, { ...attempt, rateLimit: true });
  }
  throw failure;
}

async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const res = await send(method, path, opts);
  if (res.status === 204) return undefined as T;
  return (await res.json().catch(() => null)) as T;
}

/**
 * GET for a text body (CSV exports): the same errors, step-up and events as JSON requests (gap G-12).
 * `filename` comes from the server's Content-Disposition when it sends one.
 */
async function text(path: string, query?: Query): Promise<{ text: string; filename?: string }> {
  const res = await send('GET', path, { query, accept: 'text/csv, application/json' });
  const filename = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1];
  return { text: await res.text(), ...(filename ? { filename } : {}) };
}

export const http = {
  text,
  get: <T>(path: string, query?: Query, opts?: Pick<RequestOptions, 'background'>) => request<T>('GET', path, { ...opts, query }),
  post: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, 'body'>) => request<T>('POST', path, { ...opts, body }),
  patch: <T>(path: string, body: unknown, opts?: Pick<RequestOptions, 'ifMatch' | 'idempotencyKey'>) => request<T>('PATCH', path, { ...opts, body }),
  delete: <T = void>(path: string, opts?: Pick<RequestOptions, 'idempotencyKey'>) => request<T>('DELETE', path, opts),
};
