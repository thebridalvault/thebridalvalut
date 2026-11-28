import 'server-only';
import { hash as bcryptHash, parseOptions, verify as bcryptVerify } from '@node-rs/bcrypt';
import { createHash, createHmac, hkdfSync } from 'node:crypto';
import { env } from './env';

/*
 * Passwords (docs/backend/security.md §4, D-368). bcrypt at a stated cost, so it can't drift with
 * the library's default. Input is NFKC-normalised first, so the same password typed on a Mac, a
 * Windows till or a tablet keyboard hashes the same.
 *
 * bcrypt reads only the first 72 bytes and has no secret input, so the password is pre-hashed:
 * HMAC-SHA256 under a pepper derived from HASH_PEPPER (ASVS 2.4.5), base64 → 44 ASCII characters,
 * no NUL bytes, every byte of a 128-character password counted (ASVS 2.1.3). The pepper lives in
 * the environment, never in the database, so a stolen database alone can't be attacked offline.
 * Peppered hashes are stored as `p2:$2b$…`; without a pepper (development) the pre-hash is plain
 * sha256 and the hash has no prefix, and is re-hashed once a pepper is set. Argon2id hashes from
 * before D-368 (`$argon2id$…`, `p1:…`) never verify: those users reset their password. Rotating
 * HASH_PEPPER therefore means everyone sets a new password (runbooks.md §2).
 */

export const BCRYPT_COST = 12;

const PEPPERED = 'p2:';

let cachedPepper: { from: string; key: Buffer } | null = null;
function pepper(): Buffer | undefined {
  const from = env().HASH_PEPPER;
  if (!from) return undefined;
  if (cachedPepper?.from !== from) cachedPepper = { from, key: Buffer.from(hkdfSync('sha256', Buffer.from(from, 'utf8'), Buffer.alloc(0), 'tbv/password/v1', 32)) };
  return cachedPepper.key;
}

function prehash(plain: string, secret: Buffer | undefined): string {
  const normalised = plain.normalize('NFKC');
  return (secret ? createHmac('sha256', secret) : createHash('sha256')).update(normalised, 'utf8').digest('base64');
}

export async function hashPassword(plain: string): Promise<string> {
  const secret = pepper();
  const hashed = await bcryptHash(prehash(plain, secret), { cost: BCRYPT_COST });
  return secret ? PEPPERED + hashed : hashed;
}

const isBcrypt = (hashed: string) => /^\$2[aby]\$\d\d\$/.test(hashed);

export async function verifyPassword(hashed: string, plain: string): Promise<boolean> {
  try {
    const peppered = hashed.startsWith(PEPPERED);
    const stored = peppered ? hashed.slice(PEPPERED.length) : hashed;
    if (!isBcrypt(stored)) return false; // argon2id from before D-368, or anything malformed
    const secret = pepper();
    if (peppered && !secret) return false;
    return await bcryptVerify(prehash(plain, peppered ? secret : undefined), stored);
  } catch {
    return false; // a malformed stored hash never signs anyone in
  }
}

/** True when a stored hash uses another cost than BCRYPT_COST, or lacks the pepper while one is set: re-hash after a good sign-in. */
export function needsRehash(hashed: string): boolean {
  const peppered = hashed.startsWith(PEPPERED);
  if (peppered !== Boolean(pepper())) return true;
  const stored = peppered ? hashed.slice(PEPPERED.length) : hashed;
  if (!isBcrypt(stored)) return true;
  try {
    return parseOptions(stored).cost !== BCRYPT_COST;
  } catch {
    return true;
  }
}

let burnHash: Promise<string> | null = null;

/**
 * Does the work of a real check against a throwaway hash, so an unknown or locked account takes
 * as long as a wrong password and timing can't reveal which emails exist.
 */
export async function burnPasswordCheck(plain: string): Promise<void> {
  burnHash ??= hashPassword(`burn-${Math.random()}`);
  await verifyPassword(await burnHash, plain);
}
