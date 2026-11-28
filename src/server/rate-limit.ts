import 'server-only';
import { RateLimit } from '@/models/RateLimit';
import { pepperHash } from './crypto';
import { failures } from './errors';

/*
 * Fixed-window counters in Mongo (D-243): serverless instances share no memory. Subjects
 * (email, IP, device, user) are stored as keyed hashes. Limits per endpoint: api-contract §3.
 */

export interface RateRule {
  /** Bucket name, e.g. 'login:email'. */
  name: string;
  limit: number;
  windowSec: number;
}

export interface RateResult {
  allowed: boolean;
  count: number;
  retryAfterSec: number;
}

/*
 * Windows align to the epoch, so a run that counts to a limit across :00/:15/:30/:45 starts over
 * half-way. Tests pin this clock (src/server/test/mongo.ts); production always reads Date.now().
 */
let clock = () => Date.now();
export function setRateLimitClock(fn: () => number) {
  clock = fn;
}

function bucket(rule: RateRule, subject: string, now: number) {
  const windowMs = rule.windowSec * 1000;
  const start = Math.floor(now / windowMs) * windowMs;
  return { id: `${rule.name}:${pepperHash(subject)}:${start}`, end: start + windowMs };
}

function increment(id: string, end: number) {
  return RateLimit.findOneAndUpdate({ _id: id }, { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(end) } }, { upsert: true, returnDocument: 'after' }).lean();
}

/** Counts one hit and says whether it's still within the limit. */
export async function hit(rule: RateRule, subject: string, now = clock()): Promise<RateResult> {
  const { id, end } = bucket(rule, subject, now);
  let doc;
  try {
    doc = await increment(id, end);
  } catch (e) {
    // Two first hits raced to insert the window; the loser's retry finds the row and increments it.
    if ((e as { code?: number }).code !== 11000) throw e;
    doc = await increment(id, end);
  }
  const count = doc!.count;
  return { allowed: count <= rule.limit, count, retryAfterSec: Math.max(1, Math.ceil((end - now) / 1000)) };
}

/** Reads the window without counting (e.g. a login lockout check before verifying a password). */
export async function peek(rule: RateRule, subject: string, now = clock()): Promise<RateResult> {
  const { id, end } = bucket(rule, subject, now);
  const doc = await RateLimit.findById(id).lean();
  const count = doc?.count ?? 0;
  return { allowed: count < rule.limit, count, retryAfterSec: Math.max(1, Math.ceil((end - now) / 1000)) };
}

/** Clears the current window (a successful password reset clears the login lockout). */
export async function clear(rule: RateRule, subject: string, now = clock()) {
  await RateLimit.deleteOne({ _id: bucket(rule, subject, now).id });
}

/** Counts a hit and throws 429 RATE_LIMITED { retryAfterSec } once over the limit. */
export async function enforce(rule: RateRule, subject: string, now = clock()): Promise<void> {
  const r = await hit(rule, subject, now);
  if (!r.allowed) throw failures.rateLimited(r.retryAfterSec);
}
