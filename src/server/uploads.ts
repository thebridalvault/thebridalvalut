import 'server-only';
import { randomBytes } from 'node:crypto';
import { Customer } from '@/models/Customer';
import { Upload } from '@/models/Upload';
import { UPLOAD_RULES, type UploadKind, type UploadPresignInput } from '@/validators/upload';
import type { Actor } from './actor';
import type { AuditEntry } from './audit';
import { demand } from './authorize';
import { ApiFailure, failures } from './errors';
import { InvalidImage, reencodeImage, type ImageType } from './images';
import type { Permission } from './permissions';
import { objectStore } from './storage';

/*
 * Uploads (api-contract §1.4, D-238, D-378). presign → the browser POSTs a signed form to
 * Cloudinary, private `tmp/<uploadId>` → complete: the server reads the bytes back, checks them, re-encodes, writes
 * the final object and deletes the raw one. An Upload is single use and only its creator can
 * complete it. ID proofs complete through POST /api/customers/[id]/id-proofs (B4).
 */

/** The upload form is offered this long (Cloudinary itself accepts a signature for 1 h; the Upload row lives 1 h). */
export const PRESIGN_TTL_SEC = 5 * 60;
/** Booking photo links in responses. */
export const PRIVATE_URL_TTL_SEC = 15 * 60;

export const UPLOAD_PERMISSION: Record<UploadKind, Permission> = {
  product_image: 'uploads:product_image',
  booking_photo: 'uploads:booking_photo',
  id_proof: 'customers:id_proof_upload',
};

/** Final keys: random, never derived from a file name. */
export const PRODUCT_IMAGE_KEY = /^products\/[a-f0-9]{32}\.webp$/;
export const newKey = (prefix: string) => `${prefix}/${randomBytes(16).toString('hex')}.webp`;

type Ctx = { actor: Actor; req: Request; audit: (entry: AuditEntry) => Promise<void> };

const invalid = (reason: string, message = 'Use a JPG, PNG or WebP photo up to 5 MB.') => new ApiFailure('UPLOAD_INVALID', message, { reason });

/** POST /api/uploads/presign */
export async function presignUpload(input: UploadPresignInput, ctx: Ctx) {
  if (ctx.actor.type !== 'user') throw failures.unauthenticated();
  await demand(ctx, UPLOAD_PERMISSION[input.kind]);
  if (input.kind === 'id_proof' && !(await Customer.exists({ _id: input.customerId }))) throw failures.notFound('That customer');

  const uploadId = randomBytes(16).toString('hex');
  const tmpKey = `tmp/${uploadId}`;
  const rule = UPLOAD_RULES[input.kind];
  await Upload.create({
    _id: uploadId,
    kind: input.kind,
    userId: ctx.actor.id,
    ...(input.kind === 'id_proof' ? { customerId: input.customerId } : {}),
    contentType: input.contentType,
    size: input.size,
    tmpKey,
  });
  const store = await objectStore();
  const { url, fields } = await store.presignPost({ bucket: 'private', key: tmpKey, contentType: input.contentType, maxBytes: rule.maxBytes, expiresSec: PRESIGN_TTL_SEC });
  return { uploadId, url, fields, expiresAt: new Date(Date.now() + PRESIGN_TTL_SEC * 1000).toISOString() };
}

/** POST /api/uploads/[uploadId]/complete for product images and booking photos. */
export async function completeUpload(uploadId: string, ctx: Ctx) {
  if (ctx.actor.type !== 'user') throw failures.unauthenticated();
  // Someone else's upload reads exactly like an unknown one.
  const upload = await Upload.findOne({ _id: uploadId, userId: ctx.actor.id }).lean<{ kind: UploadKind; tmpKey: string; contentType: string }>();
  if (!upload) throw invalid('unknown', 'That upload has expired or isn’t yours. Add the photo again.');
  await demand(ctx, UPLOAD_PERMISSION[upload.kind]);
  if (upload.kind === 'id_proof') throw invalid('kind', 'Attach ID proofs from the customer’s profile.');

  // Single use: only the call that flips pending → used goes on.
  const claimed = await Upload.updateOne({ _id: uploadId, status: 'pending' }, { $set: { status: 'used' } });
  if (claimed.modifiedCount !== 1) throw invalid('used', 'That photo was already added. Add it again if it’s missing.');

  const store = await objectStore();
  const rule = UPLOAD_RULES[upload.kind];
  try {
    const raw = await store.get('private', upload.tmpKey, rule.maxBytes);
    if (!raw) throw invalid('missing', 'The photo didn’t reach storage. Add it again.');
    if (raw.length > rule.maxBytes) throw invalid('size');

    let image;
    try {
      image = await reencodeImage(raw, upload.contentType as ImageType);
    } catch (e) {
      if (e instanceof InvalidImage) throw invalid(e.reason, e.reason === 'size' ? 'That photo is too large. Use one under 40 megapixels.' : undefined);
      throw e;
    }

    if (upload.kind === 'product_image') {
      const key = newKey('products');
      await store.put('public', key, image.data, 'image/webp');
      await Upload.updateOne({ _id: uploadId }, { $set: { finalKey: key, placeholder: image.placeholder } });
      return { image: { url: store.publicUrl(key), placeholder: image.placeholder } };
    }
    const key = newKey('booking-photos');
    await store.put('private', key, image.data, 'image/webp');
    await Upload.updateOne({ _id: uploadId }, { $set: { finalKey: key } });
    return { image: { key, url: await store.presignGet(key, PRIVATE_URL_TTL_SEC) } };
  } finally {
    // The raw upload never outlives this call, valid or not.
    await store.delete('private', upload.tmpKey).catch(() => undefined);
  }
}

/** Placeholders for product image keys still known from their uploads (the Upload row lives 1 h). */
export async function placeholdersFor(keys: string[]): Promise<Map<string, string>> {
  if (!keys.length) return new Map();
  const rows = await Upload.find({ kind: 'product_image', status: 'used', finalKey: { $in: keys } }, { finalKey: 1, placeholder: 1 }).lean();
  return new Map(rows.filter((r) => r.finalKey && r.placeholder).map((r) => [r.finalKey!, r.placeholder!]));
}
