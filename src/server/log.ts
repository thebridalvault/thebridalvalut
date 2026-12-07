import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import { redact } from './audit';

/*
 * Structured logs (B8, docs/backend/monitoring.md): one JSON object per line, which Vercel's log
 * drain forwards to the alerting tool. Every line has `ts`, `level`, `event` and the `requestId` of
 * the request in progress (apiRoute sets it), so a line from deep inside a handler or an email
 * send still joins up with its request. Never bodies, tokens, codes or personal data: fields go
 * through the audit redactor (secret-looking and personal keys) and every string is scrubbed of
 * anything shaped like an email address, a phone number or a token. Ids are internal ObjectIds.
 */

export type LogLevel = 'info' | 'warn' | 'error';

/** The events alerts are built on (monitoring.md §3). Anything else is context. */
export type LogEvent =
  | 'http.request'
  | 'http.error'
  | 'auth.login_failed'
  | 'auth.account_locked'
  | 'authz.denied'
  | 'db.slow_query'
  | 'db.privileged_user'
  | 'db.shared_tier'
  | 'cron.completed'
  | 'cron.failed'
  | 'booking.overbooked'
  | 'audit.write_failed'
  | 'email.failed'
  | 'whatsapp.failed'
  | 'whatsapp.sent'
  | 'whatsapp.retry'
  | 'whatsapp.config_error'
  | 'whatsapp.preview'
  | 'webhook.invalid_signature'
  | 'webhook.ignored'
  | 'pii.decrypt_failed'
  | 'storage.delete_failed'
  | 'auth.error'
  | 'auth.warn'
  | 'breach_check.skipped'
  | 'signin_device.failed'
  | 'perf.db'
  | 'perf.span';

/** PERF_TRACE=1 only (scripts/perf, docs/performance): database commands and their time within one request. */
export interface RequestTrace {
  db: number;
  dbMs: number;
}

const tracing = () => process.env.PERF_TRACE === '1';
const context = new AsyncLocalStorage<{ requestId: string; trace?: RequestTrace }>();

export const withRequestId = <T>(requestId: string, fn: () => T): T => context.run({ requestId, trace: tracing() ? { db: 0, dbMs: 0 } : undefined }, fn);
export const currentRequestId = (): string | undefined => context.getStore()?.requestId;
export const currentTrace = (): RequestTrace | undefined => context.getStore()?.trace;

/** PERF_TRACE=1: runs `fn` with its own database counters and logs `perf.span` (label, ms, queries). Otherwise just runs it. */
export async function traced<T>(label: string, fn: () => Promise<T>): Promise<T> {
  if (!tracing()) return fn();
  const trace: RequestTrace = { db: 0, dbMs: 0 };
  const started = performance.now();
  try {
    return await context.run({ requestId: currentRequestId() ?? label, trace }, fn);
  } finally {
    log('info', 'perf.span', { label, ms: Math.round(performance.now() - started), db: trace.db, dbMs: Math.round(trace.dbMs) });
  }
}

const EMAIL = /[^\s@"'<>(),;:]+@[^\s@"'<>(),;:]+\.[a-z]{2,}/gi;
/** 8–15 digits on their own, optionally spaced (Indian mobiles are written "98201 23456"); dates keep their dashes, hex ids their digits. */
const PHONE = /(?<!\w)\+?\d(?: ?\d){7,14}(?!\w)/g;
/** Base64url/hex runs of 32+: session, invite, reset, device and document tokens, signatures. */
const TOKEN = /[A-Za-z0-9_-]{32,}/g;

export function scrubText(text: string, max = 500): string {
  return text.replace(EMAIL, '[email]').replace(TOKEN, '[token]').replace(PHONE, '[number]').slice(0, max);
}

function scrub(value: unknown): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object' && !(value instanceof Date)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v)]));
  return value;
}

type Sink = (line: string, level: LogLevel) => void;
const defaultSink: Sink = (line, level) => {
  // Tests keep the error lines (they explain a failure) and drop the expected noise (requests, refusals).
  if (process.env.NODE_ENV === 'test' && level !== 'error') return;
  if (level === 'info') console.log(line);
  else console.error(line);
};
let sink: Sink = defaultSink;

/** Tests capture lines; pass nothing to restore the default. */
export function setLogSink(fn?: Sink) {
  sink = fn ?? defaultSink;
}

/** `fields.requestId` overrides the current one (a driver event that fires outside the request's context). */
export function log(level: LogLevel, event: LogEvent, fields: Record<string, unknown> = {}) {
  const { requestId: given, ...rest } = fields;
  const requestId = typeof given === 'string' ? given : currentRequestId();
  const safe = scrub(redact(rest)) as Record<string, unknown>;
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, requestId, ...safe });
  try {
    sink(line, level);
  } catch {
    // Logging never breaks a request.
  }
}

/** `Name: message` of an error, scrubbed; a non-Error becomes its type. */
export const errorText = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : typeof e);

/**
 * A scheduled job's outcome, for the "failed cron run" alert: `cron.completed` with its duration
 * and its flat results (counts, `ran`, `reason`), or `cron.failed` with the error (rethrown, so the caller still answers 500).
 */
export async function logJob<T>(job: string, fn: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    const result = await fn();
    const summary = result && typeof result === 'object' ? Object.fromEntries(Object.entries(result).filter(([, v]) => ['number', 'boolean', 'string'].includes(typeof v))) : {};
    log('info', 'cron.completed', { job, ms: Date.now() - started, ...summary });
    return result;
  } catch (e) {
    log('error', 'cron.failed', { job, ms: Date.now() - started, error: errorText(e) });
    throw e;
  }
}

/**
 * The route as declared, not as called: `/api/invites/abc…` logs as `/api/invites/[token]`, so
 * tokens, codes and ids in the path never reach a log line or an audit row.
 */
export function routeLabel(pathname: string, params: Record<string, string | string[]> = {}): string {
  let label = pathname;
  for (const [name, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      const joined = value.map(encodeURIComponent).join('/');
      if (joined) label = label.replace(`/${joined}`, `/[...${name}]`);
    } else if (value) {
      label = label.replace(`/${encodeURIComponent(value)}`, `/[${name}]`);
    }
  }
  return label;
}
