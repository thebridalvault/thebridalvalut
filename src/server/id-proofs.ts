import 'server-only';
import { randomBytes } from 'node:crypto';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { ID_PROOF_MAX_BYTES } from '@/lib/customer-constants';
import { Customer } from '@/models/Customer';
import { Upload } from '@/models/Upload';
import { User } from '@/models/User';
import type { IdProofDTO } from '@/services/types';
import type { IdProofCompleteInput } from '@/validators/customer';
import type { Actor } from './actor';
import type { AuditEntry } from './audit';
import { demand } from './authorize';
import { openProofKey, sealProofKey } from './customer-pii';
import { loadCustomer } from './customers';
import { withTransaction } from './db';
import { ApiFailure, failures } from './errors';
import { InvalidImage, reencodeImage, type ImageType } from './images';
import { objectStore } from './storage';
import { log } from './log';
import { presignUpload } from './uploads';

/*
 * ID proofs (api-contract §3 B4, D-153, D-292). The file goes browser → private bucket `tmp/`
 * through a presigned POST (JPG, PNG or PDF, ≤ 5 MB); finalising reads it back, checks the bytes
 * (images re-encoded without metadata, PDFs refused when they carry scripts, launch actions or
 * attachments), writes `id-proofs/<random>` to private storage and stores only the sealed key. Viewing
 * writes a critical audit row and answers a 5-minute signed link; the key itself never leaves.
 */

/** A view link works this long (the B4 prompt, D-153). */
export const ID_PROOF_URL_TTL_SEC = 5 * 60;

type Ctx = { actor: Actor; req: Request; audit: (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void> };

const invalid = (reason: string, message = 'Use a JPG, PNG or PDF file up to 5 MB.') => new ApiFailure('UPLOAD_INVALID', message, { reason });

/** Customers that can still take a document: not merged away, not erased. */
async function liveCustomer(id: string) {
  const c = await loadCustomer(id);
  if (c.anonymisedAt) throw failures.notFound('That customer');
  return c;
}

/** POST /api/customers/[id]/id-proofs/presign (the B4 prompt): /api/uploads/presign for kind id_proof, scoped by the path. */
export async function presignIdProof(customerId: string, input: { contentType: string; size: number }, ctx: Ctx) {
  await liveCustomer(customerId);
  return presignUpload({ kind: 'id_proof', contentType: input.contentType, size: input.size, customerId }, ctx);
}

/*
 * PDF names that run code, open other programs or carry other files. `#xx` escapes in names are
 * decoded first (`/J#61vaScript`). Compressed object streams can still hide a name, which is why
 * links open on the storage domain, never the app's (a PDF can't reach the app's cookies).
 */
const PDF_ACTIVE = /\/(?:JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|XFA|SubmitForm|ImportData)(?![A-Za-z])/;

export function checkPdf(buf: Buffer): void {
  if (buf.toString('latin1', 0, 5) !== '%PDF-') throw invalid('type');
  const text = buf.toString('latin1').replace(/#([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  if (PDF_ACTIVE.test(text)) throw invalid('active', 'That PDF contains scripts or attachments. Scan or photograph the document instead.');
}

/** POST /api/customers/[id]/id-proofs: single use, creator only, this customer's upload only. */
export async function completeIdProof(customerId: string, input: IdProofCompleteInput, ctx: Ctx): Promise<{ idProof: IdProofDTO }> {
  if (ctx.actor.type !== 'user') throw failures.unauthenticated();
  await liveCustomer(customerId);
  // Someone else's upload, another kind or another customer's reads exactly like an unknown one.
  const upload = await Upload.findOne({ _id: input.uploadId, userId: ctx.actor.id, kind: 'id_proof', customerId }).lean<{ tmpKey: string; contentType: string }>();
  if (!upload) throw invalid('unknown', 'That upload has expired or isn’t yours. Upload the file again.');
  const claimed = await Upload.updateOne({ _id: input.uploadId, status: 'pending' }, { $set: { status: 'used' } });
  if (claimed.modifiedCount !== 1) throw invalid('used', 'That file was already added. Upload it again if it’s missing.');

  const store = await objectStore();
  let finalKey: string | undefined;
  try {
    const raw = await store.get('private', upload.tmpKey, ID_PROOF_MAX_BYTES);
    if (!raw) throw invalid('missing', 'The file didn’t reach storage. Upload it again.');
    if (raw.length > ID_PROOF_MAX_BYTES) throw invalid('size');

    let data: Buffer;
    let contentType: string;
    if (upload.contentType === 'application/pdf') {
      checkPdf(raw);
      data = raw;
      contentType = 'application/pdf';
    } else {
      try {
        data = (await reencodeImage(raw, upload.contentType as ImageType)).data;
      } catch (e) {
        if (e instanceof InvalidImage) throw invalid(e.reason, e.reason === 'size' ? 'That photo is too large. Use one under 40 megapixels.' : undefined);
        throw e;
      }
      contentType = 'image/webp';
    }

    finalKey = `id-proofs/${randomBytes(16).toString('hex')}.${contentType === 'application/pdf' ? 'pdf' : 'webp'}`;
    await store.put('private', finalKey, data, contentType);

    const proofId = new mongoose.Types.ObjectId();
    const proof = {
      _id: proofId,
      kind: input.kind,
      fileName: input.fileName ?? `${input.kind}.${contentType === 'application/pdf' ? 'pdf' : 'jpg'}`,
      contentType,
      size: data.length,
      storageKeyEnc: sealProofKey(customerId, String(proofId), finalKey),
      uploadedBy: new mongoose.Types.ObjectId(ctx.actor.id),
      uploadedAt: new Date(),
    };
    await withTransaction(async (session) => {
      const r = await Customer.updateOne({ _id: customerId, mergedInto: { $exists: false }, anonymisedAt: { $exists: false } }, { $push: { idProofs: proof } }, { session });
      if (r.modifiedCount !== 1) throw failures.notFound('That customer');
      await Upload.updateOne({ _id: input.uploadId }, { $set: { finalKey } }, { session });
      await ctx.audit({ action: 'customer.id_proof.add', entity: 'customer', entityId: customerId, meta: { proofId: String(proofId), kind: input.kind, contentType } }, { session });
    });
    finalKey = undefined; // committed: keep the file
    const by = { id: ctx.actor.id, name: (await User.findById(ctx.actor.id, { name: 1 }).lean<{ name: string }>())?.name ?? 'Former staff' };
    return { idProof: { id: String(proofId), kind: proof.kind, fileName: proof.fileName, contentType, size: proof.size, uploadedBy: by, uploadedAt: proof.uploadedAt.toISOString() } };
  } finally {
    // The raw upload never outlives this call; a final object whose record didn't commit goes too.
    await store.delete('private', upload.tmpKey).catch(() => undefined);
    if (finalKey) await store.delete('private', finalKey).catch(() => undefined);
  }
}

async function findProof(customerId: string, proofId: string) {
  const c = await loadCustomer(customerId);
  const proof = c.idProofs.find((p) => String(p._id) === proofId);
  if (!proof) throw failures.notFound('That document');
  return proof as typeof proof & { _id: Types.ObjectId };
}

/**
 * GET /api/customers/[id]/id-proofs/[proofId]: needs customers:id_proof_view (route) and
 * customers:read_pii (here). The audit row is written first and is critical: no row, no link.
 */
export async function idProofLink(customerId: string, proofId: string, ctx: Ctx): Promise<{ url: string; expiresAt: string }> {
  await demand(ctx, 'customers:read_pii');
  const proof = await findProof(customerId, proofId);
  await ctx.audit({ action: 'customer.id_proof.view', entity: 'customer', entityId: customerId, meta: { proofId, kind: proof.kind } }, { critical: true });
  const store = await objectStore();
  const url = await store.presignGet(openProofKey(customerId, proofId, proof.storageKeyEnc), ID_PROOF_URL_TTL_SEC);
  return { url, expiresAt: new Date(Date.now() + ID_PROOF_URL_TTL_SEC * 1000).toISOString() };
}

/** DELETE /api/customers/[id]/id-proofs/[proofId] (Admin, step-up): the record goes in a transaction with its audit row, then the file. */
export async function removeIdProof(customerId: string, proofId: string, ctx: Ctx): Promise<null> {
  const proof = await findProof(customerId, proofId);
  const key = openProofKey(customerId, proofId, proof.storageKeyEnc);
  await withTransaction(async (session) => {
    const r = await Customer.updateOne({ _id: customerId }, { $pull: { idProofs: { _id: proof._id } } }, { session });
    if (r.modifiedCount !== 1) throw failures.notFound('That document');
    await ctx.audit({ action: 'customer.id_proof.remove', entity: 'customer', entityId: customerId, meta: { proofId, kind: proof.kind } }, { session });
  });
  const store = await objectStore();
  await store.delete('private', key).catch(() => log('error', 'storage.delete_failed', { kind: 'id_proof', customerId }));
  return null;
}
