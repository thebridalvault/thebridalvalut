import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { env } from './env';

/*
 * Object storage (D-237, D-284, D-378), on Cloudinary. Two "buckets", mapped to delivery types:
 *   public  → product images, delivery type `upload`, served by Cloudinary's CDN (res.cloudinary.com);
 *   private → raw uploads under `tmp/` (swept after a day by the daily cron), booking photos,
 *             ID proofs and invoice PDFs, delivery type `authenticated`, read only through
 *             short-lived signed download links.
 * Browsers upload with a signed form whose signature pins the public ID and delivery type. Cloudinary
 * can't pin the size or type, so the complete step checks both from the bytes (api-contract §1.4).
 *
 * Production uses Cloudinary (the env makes its credentials required). Outside production without
 * them, a local folder stands in (`.data/storage`, served by the dev-only /api/dev/storage route)
 * so uploads work end to end offline. Tests install an in-memory store.
 */

export type Bucket = 'public' | 'private';

export interface PresignedPost {
  url: string;
  fields: Record<string, string>;
}

export interface ObjectStore {
  readonly kind: 'cloudinary' | 'local' | 'memory';
  presignPost(o: { bucket: Bucket; key: string; contentType: string; maxBytes: number; expiresSec: number }): Promise<PresignedPost>;
  /** Size and type, or null when the object doesn't exist. */
  head(bucket: Bucket, key: string): Promise<{ size: number; contentType?: string } | null>;
  /** Reads at most `maxBytes + 1` bytes, so a caller can tell an oversized object without loading it. Null when missing. */
  get(bucket: Bucket, key: string, maxBytes: number): Promise<Buffer | null>;
  put(bucket: Bucket, key: string, body: Buffer, contentType: string): Promise<void>;
  delete(bucket: Bucket, key: string): Promise<void>;
  /** Deletes objects under `prefix` older than `ageMs` (Cloudinary has no lifecycle rules); answers how many went. */
  deleteOlderThan(bucket: Bucket, prefix: string, ageMs: number): Promise<number>;
  /** Public bucket only. */
  publicUrl(key: string): string;
  /** Private bucket: a short-lived GET link; `filename` names the download where the store can (PDFs, D-334). */
  presignGet(key: string, expiresSec: number, opts?: { filename?: string }): Promise<string>;
}

/* ---------- Cloudinary ---------- */

type Cloudinary = (typeof import('cloudinary'))['v2'];

const CONTENT_TYPES: Record<string, string> = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' };

/**
 * How a key is stored: `.webp` keys (re-encoded images) as `image` resources, whose public ID drops
 * the extension; everything else (raw uploads, PDFs) as `raw`, byte for byte, public ID = the key.
 * Cloudinary never parses an untrusted file: raw uploads are only ever bytes to it.
 */
export function cloudinaryAsset(bucket: Bucket, key: string) {
  const image = key.endsWith('.webp');
  return {
    resourceType: image ? ('image' as const) : ('raw' as const),
    publicId: image ? key.slice(0, -'.webp'.length) : key,
    format: image ? 'webp' : '',
    type: bucket === 'public' ? ('upload' as const) : ('authenticated' as const),
  };
}

/** Reads a response body, stopping one byte past `maxBytes`. */
async function readCapped(res: Response, maxBytes: number): Promise<Buffer> {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  while (total <= maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
    total += value.length;
  }
  await reader.cancel().catch(() => undefined);
  return Buffer.concat(chunks).subarray(0, maxBytes + 1);
}

/** The Cloudinary store; `sdk` is injectable so tests can sign without the network. */
export function cloudinaryStore(sdk: Cloudinary, creds: { cloudName: string; apiKey: string; apiSecret: string }): ObjectStore {
  const { cloudName, apiKey, apiSecret } = creds;
  sdk.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  const missing = (err: unknown) => {
    const x = err as { http_code?: number; error?: { http_code?: number } };
    return x?.http_code === 404 || x?.error?.http_code === 404;
  };
  const deliveryUrl = (key: string) => {
    const a = cloudinaryAsset('public', key);
    return `https://res.cloudinary.com/${cloudName}/${a.resourceType}/upload/${key}`;
  };
  const signedDownload = (bucket: Bucket, key: string, expiresSec: number) => {
    const a = cloudinaryAsset(bucket, key);
    return sdk.utils.private_download_url(a.publicId, a.format, { resource_type: a.resourceType, type: a.type, expires_at: Math.floor(Date.now() / 1000) + expiresSec });
  };

  return {
    kind: 'cloudinary',
    // Raw uploads only ever go to the private `tmp/` area; the signature pins the public ID and type.
    async presignPost({ bucket, key }) {
      const a = cloudinaryAsset(bucket, key);
      const params = { timestamp: String(Math.floor(Date.now() / 1000)), public_id: a.publicId, type: a.type, overwrite: 'false' };
      const signature = sdk.utils.api_sign_request(params, apiSecret);
      return { url: `https://api.cloudinary.com/v1_1/${cloudName}/${a.resourceType}/upload`, fields: { ...params, api_key: apiKey, signature } };
    },
    async head(bucket, key) {
      const a = cloudinaryAsset(bucket, key);
      try {
        const r = (await sdk.api.resource(a.publicId, { resource_type: a.resourceType, type: a.type })) as { bytes?: number; format?: string };
        return { size: r.bytes ?? 0, contentType: CONTENT_TYPES[(r.format ?? key.split('.').pop() ?? '').toLowerCase()] };
      } catch (err) {
        if (missing(err)) return null;
        throw err;
      }
    },
    async get(bucket, key, maxBytes) {
      const res = await fetch(bucket === 'public' ? deliveryUrl(key) : signedDownload(bucket, key, 60), { cache: 'no-store' });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Cloudinary read failed (${res.status}).`);
      return readCapped(res, maxBytes);
    },
    async put(bucket, key, body) {
      const a = cloudinaryAsset(bucket, key);
      await new Promise<void>((resolve, reject) => {
        const stream = sdk.uploader.upload_stream({ public_id: a.publicId, resource_type: a.resourceType, type: a.type, overwrite: true, invalidate: true }, (err) => (err ? reject(err) : resolve()));
        stream.end(body);
      });
    },
    async delete(bucket, key) {
      const a = cloudinaryAsset(bucket, key);
      await sdk.uploader.destroy(a.publicId, { resource_type: a.resourceType, type: a.type, invalidate: true });
    },
    async deleteOlderThan(bucket, prefix, ageMs) {
      const cutoff = Date.now() - ageMs;
      const type = cloudinaryAsset(bucket, prefix).type;
      let removed = 0;
      // Images and raw files live apart in Cloudinary; a prefix can hold both.
      for (const resource_type of ['raw', 'image'] as const) {
        const old: string[] = [];
        let next_cursor: string | undefined;
        do {
          const page = (await sdk.api.resources({ type, resource_type, prefix, max_results: 500, ...(next_cursor ? { next_cursor } : {}) })) as { resources: { public_id: string; created_at: string }[]; next_cursor?: string };
          old.push(...page.resources.filter((r) => Date.parse(r.created_at) < cutoff).map((r) => r.public_id));
          next_cursor = page.next_cursor;
        } while (next_cursor);
        for (let i = 0; i < old.length; i += 100) {
          await sdk.api.delete_resources(old.slice(i, i + 100), { type, resource_type });
        }
        removed += old.length;
      }
      return removed;
    },
    publicUrl: (key) => deliveryUrl(key),
    // The download API names the file after its public ID; it takes no filename (D-378).
    presignGet: async (key, expiresSec) => signedDownload('private', key, expiresSec),
  };
}

/* ---------- local folder (development only) ---------- */

/*
 * Where the dev store keeps files; git-ignored. The turbopackIgnore comments keep the build from
 * tracing the whole project into every server function that imports this file (the paths are
 * only known at run time, and only outside production), which made each function ~1,600 files.
 */
export const LOCAL_STORAGE_ROOT = resolve(/*turbopackIgnore: true*/ process.cwd(), '.data', 'storage');
/** The dev-only route that stands in for the bucket endpoints. */
export const LOCAL_STORAGE_ROUTE = '/api/dev/storage';

const KEY_PATTERN = /^[a-z0-9-]+(\/[a-z0-9-]+)*(\.[a-z0-9]+)?$/;

/** The file behind a key, refusing anything that could step outside the bucket folder. */
export function localPath(bucket: Bucket, key: string, base = LOCAL_STORAGE_ROOT): string {
  if (!KEY_PATTERN.test(key)) throw new Error('Invalid storage key.');
  const root = join(/*turbopackIgnore: true*/ base, bucket);
  const p = resolve(/*turbopackIgnore: true*/ root, key);
  if (!p.startsWith(root + sep)) throw new Error('Invalid storage key.');
  return p;
}

/* The dev store signs its upload policies and GET links like Cloudinary does, so the flow (and its limits) stay the same. */
const localSecret = () => env().AUTH_SECRET ?? env().HASH_PEPPER ?? 'tbv-local-storage-dev-only';
export const signLocal = (payload: string) => createHmac('sha256', localSecret()).update(payload).digest('base64url');
export function verifyLocal(payload: string, signature: string): boolean {
  const a = Buffer.from(signLocal(payload));
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface LocalPolicy {
  bucket: Bucket;
  key: string;
  contentType: string;
  maxBytes: number;
  /** Epoch ms. */
  expires: number;
}

/** `root` is for tests; the app always uses LOCAL_STORAGE_ROOT. */
export function localStore(root = LOCAL_STORAGE_ROOT): ObjectStore {
  const typeFile = (p: string) => `${p}.type`;
  const pathOf = (bucket: Bucket, key: string) => localPath(bucket, key, root);
  return {
    kind: 'local',
    async presignPost({ bucket, key, contentType, maxBytes, expiresSec }) {
      const policy = Buffer.from(JSON.stringify({ bucket, key, contentType, maxBytes, expires: Date.now() + expiresSec * 1000 } satisfies LocalPolicy)).toString('base64url');
      return { url: `${LOCAL_STORAGE_ROUTE}/upload`, fields: { key, 'Content-Type': contentType, policy, signature: signLocal(policy) } };
    },
    async head(bucket, key) {
      try {
        const p = pathOf(bucket, key);
        const s = await stat(p);
        const contentType = await readFile(typeFile(p), 'utf8').catch(() => undefined);
        return { size: s.size, contentType };
      } catch {
        return null;
      }
    },
    async get(bucket, key, maxBytes) {
      try {
        const buf = await readFile(pathOf(bucket, key));
        return buf.subarray(0, maxBytes + 1);
      } catch {
        return null;
      }
    },
    async put(bucket, key, body, contentType) {
      const p = pathOf(bucket, key);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, body);
      await writeFile(typeFile(p), contentType);
    },
    async delete(bucket, key) {
      const p = pathOf(bucket, key);
      await rm(p, { force: true });
      await rm(typeFile(p), { force: true });
    },
    async deleteOlderThan(bucket, prefix, ageMs) {
      const cutoff = Date.now() - ageMs;
      const dir = join(/*turbopackIgnore: true*/ root, bucket, prefix);
      const names = await readdir(dir, { recursive: true }).catch(() => [] as string[]);
      let removed = 0;
      for (const name of names) {
        const p = join(/*turbopackIgnore: true*/ dir, name);
        if (p.endsWith('.type')) continue;
        const s = await stat(p).catch(() => null);
        if (!s?.isFile() || s.mtimeMs >= cutoff) continue;
        await rm(p, { force: true });
        await rm(typeFile(p), { force: true });
        removed++;
      }
      return removed;
    },
    publicUrl: (key) => `${LOCAL_STORAGE_ROUTE}/public/${key}`,
    async presignGet(key, expiresSec) {
      const exp = String(Date.now() + expiresSec * 1000);
      return `${LOCAL_STORAGE_ROUTE}/private/${key}?exp=${exp}&sig=${signLocal(`private/${key}:${exp}`)}`;
    },
  };
}

/* ---------- in memory (tests) ---------- */

export interface MemoryStore extends ObjectStore {
  objects: Map<string, { body: Buffer; contentType: string }>;
  /** What a browser would have POSTed to the presigned URL. */
  upload(bucket: Bucket, key: string, body: Buffer, contentType: string): void;
}

export function memoryStore(publicBase = 'https://cdn.test'): MemoryStore {
  const objects = new Map<string, { body: Buffer; contentType: string }>();
  const id = (b: Bucket, k: string) => `${b}:${k}`;
  return {
    kind: 'memory',
    objects,
    upload(bucket, key, body, contentType) {
      objects.set(id(bucket, key), { body, contentType });
    },
    async presignPost({ bucket, key, contentType, maxBytes, expiresSec }) {
      return { url: `https://${bucket}.bucket.test/`, fields: { key, 'Content-Type': contentType, 'x-max-bytes': String(maxBytes), 'x-expires-sec': String(expiresSec) } };
    },
    async head(bucket, key) {
      const o = objects.get(id(bucket, key));
      return o ? { size: o.body.length, contentType: o.contentType } : null;
    },
    async get(bucket, key, maxBytes) {
      const o = objects.get(id(bucket, key));
      return o ? o.body.subarray(0, maxBytes + 1) : null;
    },
    async put(bucket, key, body, contentType) {
      objects.set(id(bucket, key), { body, contentType });
    },
    async delete(bucket, key) {
      objects.delete(id(bucket, key));
    },
    deleteOlderThan: async () => 0,
    publicUrl: (key) => `${publicBase}/${key}`,
    presignGet: async (key, expiresSec) => `https://private.bucket.test/${key}?expires=${expiresSec}`,
  };
}

/* ---------- selection ---------- */

let override: ObjectStore | null = null;
let cached: Promise<ObjectStore> | null = null;

/** Tests swap in memoryStore(); null restores the configured one. */
export function setObjectStore(store: ObjectStore | null) {
  override = store;
  cached = null;
}

const cloudinaryConfigured = (e: ReturnType<typeof env>) => Boolean(e.CLOUDINARY_CLOUD_NAME && e.CLOUDINARY_API_KEY && e.CLOUDINARY_API_SECRET);

/** Cloudinary when its credentials are configured; outside production a local folder otherwise. */
export function objectStore(): Promise<ObjectStore> {
  if (override) return Promise.resolve(override);
  if (!cached) {
    const e = env();
    if (cloudinaryConfigured(e)) {
      cached = import('cloudinary').then(({ v2 }) => cloudinaryStore(v2, { cloudName: e.CLOUDINARY_CLOUD_NAME!, apiKey: e.CLOUDINARY_API_KEY!, apiSecret: e.CLOUDINARY_API_SECRET! }));
    } else if (e.NODE_ENV !== 'production') cached = Promise.resolve(localStore());
    // Production without credentials never gets here: env() lists them as required.
    else throw new Error('Object storage is not configured.');
    cached.catch(() => (cached = null));
  }
  return cached;
}

/** True when the local dev store is the one in use (the dev storage route answers 404 otherwise). */
export function usingLocalStore(): boolean {
  if (override) return false;
  const e = env();
  return e.NODE_ENV !== 'production' && !cloudinaryConfigured(e);
}

