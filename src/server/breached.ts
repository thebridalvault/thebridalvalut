import 'server-only';
import { createHash } from 'node:crypto';
import { env } from './env';
import { ApiFailure } from './errors';
import { log } from './log';

/*
 * New passwords are checked against Have I Been Pwned's range API with k-anonymity
 * (docs/backend/security.md §19): only the first 5 hex characters of the SHA-1 leave the server,
 * and `Add-Padding` hides how many suffixes came back. If the API is slow or down the check fails
 * open (logged), so an outage never stops someone setting a password.
 */

const RANGE_URL = 'https://api.pwnedpasswords.com/range/';
const TIMEOUT_MS = 3_000;

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

let injected: Fetcher | null | undefined;

/** Tests swap the network for a stub (or null: skip the check). */
export function setPwnedFetch(f: Fetcher | null | undefined) {
  injected = f;
}

/** Same normalisation as hashing (password.ts), so the check sees the password that gets stored. */
const sha1 = (pw: string) => createHash('sha1').update(pw.normalize('NFKC'), 'utf8').digest('hex').toUpperCase();

/** True when the password is in a known breach; false when not, or when the API can't be reached in time. */
export async function isPwnedPassword(password: string, opts: { timeoutMs?: number } = {}): Promise<boolean> {
  // Tests never reach the internet unless they inject a fetcher.
  const fetcher = injected !== undefined ? injected : env().NODE_ENV === 'test' ? null : (fetch as Fetcher);
  if (!fetcher) return false;
  const hash = sha1(password);
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);
  try {
    const res = await fetcher(`${RANGE_URL}${prefix}`, { headers: { 'Add-Padding': 'true', 'User-Agent': 'the-bridal-vault' }, signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS) });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const body = await res.text();
    for (const line of body.split('\n')) {
      const [s, count] = line.trim().split(':');
      // Padding rows have a count of 0.
      if (s === suffix && Number(count) > 0) return true;
    }
    return false;
  } catch (e) {
    log('warn', 'breach_check.skipped', { error: e instanceof Error ? e.name : 'unknown' });
    return false;
  }
}

/** Throws 400 VALIDATION_FAILED on the password field when the password has been in a breach. */
export async function assertNotPwned(password: string, path: string[] = ['password']): Promise<void> {
  if (await isPwnedPassword(password)) {
    const message = 'This password has appeared in a data breach elsewhere. Choose a different one.';
    throw new ApiFailure('VALIDATION_FAILED', message, { issues: [{ code: 'custom', path, message }] });
  }
}
