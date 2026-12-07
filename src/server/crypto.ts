import 'server-only';
import { hash as bcryptHash, verify as bcryptVerify } from '@node-rs/bcrypt';
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { env, requireEnv } from './env';

/*
 * Hashing and encryption (docs/backend/data-model.md §4, D-241):
 *   bcrypt     passwords and the kiosk exit PIN (slow on purpose, D-368)
 *   sha256     high-entropy random secrets: invite, reset, device and pairing tokens
 *   pepper     HMAC for low-entropy identifiers we only compare: IPs, emails in rate limits and logs
 *   AES-GCM    the fields we must read back (customer data from B4), bound to a context
 *   blindIndex HMAC for exact lookups on encrypted fields (phone, email from B4)
 * Passwords have their own module (password.ts).
 */

/** bcrypt cost 12 (OWASP minimum 10), stated so it can't drift. A PIN is far below bcrypt's 72-byte limit; longer input is refused, never truncated. */
const BCRYPT = { cost: 12, rejectLongPasswords: true } as const;

export const hashSecret = (plain: string) => bcryptHash(plain, BCRYPT);

export async function verifySecret(hashed: string | null | undefined, plain: string): Promise<boolean> {
  if (!hashed) {
    // Same work for an unknown account, so timing doesn't reveal which emails exist.
    await bcryptHash(plain.slice(0, 72), BCRYPT).catch(() => undefined);
    return false;
  }
  try {
    return await bcryptVerify(plain, hashed);
  } catch {
    return false;
  }
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** Keyed hash for identifiers. Dev and test fall back to plain sha256 when no pepper is set; production requires it (env.ts). */
export function pepperHash(value: string): string {
  const pepper = env().HASH_PEPPER;
  return pepper ? createHmac('sha256', pepper).update(value).digest('hex') : sha256(value);
}

/** URL-safe random token (32 bytes = 256 bits by default). */
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** Random decimal code, e.g. the 8-digit kiosk pairing code. */
export function randomDigits(length: number): string {
  let out = '';
  while (out.length < length) {
    const byte = randomBytes(1)[0]!;
    if (byte < 250) out += String(byte % 10); // reject 250–255 so every digit is equally likely
  }
  return out;
}

/** Constant time for any two strings: both sides are hashed to 32 bytes first, so length doesn't leak either. */
export function safeEqual(a: string, b: string): boolean {
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
}

/**
 * Meta's webhook signature (docs/whatsapp/plan.md §8): `X-Hub-Signature-256: sha256=<hex>`, the
 * HMAC-SHA256 of the raw body keyed with the app secret. Compared in constant time.
 */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  return safeEqual(header.slice('sha256='.length).toLowerCase(), expected);
}

/* ---------- keys: HKDF subkeys of DATA_ENCRYPTION_KEY, one per purpose and key version ---------- */

/*
 * Rotation (B8, docs/backend/key-rotation.md): DATA_ENCRYPTION_KEY is version
 * DATA_ENCRYPTION_KEY_VERSION (default 1) and seals everything new. While `npm run
 * db:rotate-data-key` re-seals old values, DATA_ENCRYPTION_KEY_PREVIOUS (the version before) still
 * opens them, and lookups match a blind index made with either key. Version 1's HKDF labels are the
 * ones B0 shipped, so existing data needs no change until a rotation.
 */
interface DataKey {
  version: number;
  master: string;
}

function keyring(): { current: DataKey; previous?: DataKey } {
  const e = env();
  const current = { version: e.DATA_ENCRYPTION_KEY_VERSION, master: requireEnv('DATA_ENCRYPTION_KEY') };
  const previous = e.DATA_ENCRYPTION_KEY_PREVIOUS && current.version > 1 ? { version: current.version - 1, master: e.DATA_ENCRYPTION_KEY_PREVIOUS } : undefined;
  return { current, previous };
}

const subkeys = new Map<string, Buffer>();

function subkey(purpose: 'enc' | 'index', key: DataKey): Buffer {
  const id = `${purpose}:${key.version}:${key.master}`;
  let k = subkeys.get(id);
  if (!k) {
    k = Buffer.from(hkdfSync('sha256', Buffer.from(key.master, 'base64'), Buffer.alloc(0), `tbv/${purpose}/v${key.version}`, 32));
    if (subkeys.size >= 8) subkeys.clear(); // key changes (tests, a rotation) drop the old subkeys
    subkeys.set(id, k);
  }
  return k;
}

/** The current key's version: what `encrypt` writes. */
export const currentKeyVersion = () => keyring().current.version;

/** The version a ciphertext was sealed with, or null when it isn't one of ours. */
export function ciphertextVersion(sealed: string): number | null {
  const m = /^v(\d{1,2})\./.exec(sealed);
  return m ? Number(m[1]) : null;
}

/* ---------- AES-256-GCM: `v<n>.<iv>.<tag>.<ciphertext>` (base64url), context bound as AAD ---------- */

/**
 * `context` names where the value lives (e.g. `customer:<id>:phone`), so a ciphertext copied to
 * another field or record fails to decrypt instead of being read as that field.
 */
export function encrypt(plain: string, context: string): string {
  const { current } = keyring();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', subkey('enc', current), iv);
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [`v${current.version}`, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join('.');
}

export function decrypt(sealed: string, context: string): string {
  const [, iv, tag, body] = sealed.split('.');
  const version = ciphertextVersion(sealed);
  const { current, previous } = keyring();
  const key = version === current.version ? current : version !== null && version === previous?.version ? previous : undefined;
  if (!key || !iv || !tag || body === undefined) throw new Error('Unknown ciphertext format or key version.');
  const decipher = createDecipheriv('aes-256-gcm', subkey('enc', key), Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(context, 'utf8'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
}

const indexWith = (key: DataKey, value: string, context: string) => createHmac('sha256', subkey('index', key)).update(`${context}\0${value}`).digest('hex');

/** Deterministic keyed hash for exact-match lookups on an encrypted field; `context` keeps fields apart. Always the current key: store this one. */
export function blindIndex(value: string, context: string): string {
  return indexWith(keyring().current, value, context);
}

/** Every index the value can be stored under right now (current key, then the previous one during a rotation): query with `$in`. */
export function blindIndexes(value: string, context: string): string[] {
  const { current, previous } = keyring();
  return previous ? [indexWith(current, value, context), indexWith(previous, value, context)] : [indexWith(current, value, context)];
}
