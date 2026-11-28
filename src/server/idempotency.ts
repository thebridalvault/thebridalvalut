import 'server-only';
import { IdempotencyRecord } from '@/models/IdempotencyRecord';
import { sha256 } from './crypto';
import { ApiFailure } from './errors';

/*
 * Idempotency-Key replay store (D-14, api-contract §1). The first request with a key inserts an
 * `in_progress` record; the response is stored when it succeeds, and a replay with the same body
 * gets it back byte for byte. A failed request deletes its record so the client can retry with the
 * same key. A record stuck `in_progress` past STALE_MS (a crash after commit) is re-run: money
 * handlers also store the key on what they create (Order.idempotencyKey, unique) so the re-run
 * finds the first result instead of creating a second.
 */

const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STALE_MS = 60_000;

export function parseIdempotencyKey(header: string | null): string {
  if (!header || !KEY_PATTERN.test(header)) {
    throw new ApiFailure('VALIDATION_FAILED', 'This request needs an Idempotency-Key (a UUID).', {
      issues: [{ code: 'custom', path: ['headers', 'idempotency-key'], message: 'Send a UUID in the Idempotency-Key header.' }],
    });
  }
  return header.toLowerCase();
}

/** Stable JSON so `{a,b}` and `{b,a}` hash the same. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

export type Begin = { kind: 'new'; id: string } | { kind: 'replay'; status: number; body: unknown };

export async function beginIdempotent(scope: { actor: string; route: string; key: string }, body: unknown, now = Date.now()): Promise<Begin> {
  const id = sha256(`${scope.actor}|${scope.route}|${scope.key}`);
  const requestHash = sha256(stableStringify(body));
  try {
    await IdempotencyRecord.create({ _id: id, requestHash, status: 'in_progress', createdAt: new Date(now) });
    return { kind: 'new', id };
  } catch (e) {
    if ((e as { code?: number }).code !== 11000) throw e;
  }
  const existing = await IdempotencyRecord.findById(id).lean();
  if (!existing) return beginIdempotent(scope, body, now); // expired between the two calls
  if (existing.requestHash !== requestHash) {
    throw new ApiFailure('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different request.');
  }
  if (existing.status === 'done' && existing.response) return { kind: 'replay', status: existing.response.status!, body: existing.response.body };
  if (now - existing.createdAt.getTime() < STALE_MS) {
    throw new ApiFailure('REQUEST_IN_PROGRESS', 'This request is still being processed. Try again in a moment.', { retryAfterSec: 1 });
  }
  // Stale: take it over (the handler's own unique key stops a double write).
  const taken = await IdempotencyRecord.findOneAndUpdate({ _id: id, status: 'in_progress', createdAt: existing.createdAt }, { $set: { createdAt: new Date(now) } }, { returnDocument: 'after' }).lean();
  if (!taken) throw new ApiFailure('REQUEST_IN_PROGRESS', 'This request is still being processed. Try again in a moment.', { retryAfterSec: 1 });
  return { kind: 'new', id };
}

export async function completeIdempotent(id: string, status: number, body: unknown) {
  await IdempotencyRecord.updateOne({ _id: id }, { $set: { status: 'done', response: { status, body } } });
}

export async function abandonIdempotent(id: string) {
  await IdempotencyRecord.deleteOne({ _id: id, status: 'in_progress' });
}
