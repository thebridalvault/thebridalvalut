import { z } from 'zod';
import { ID_PROOF_MAX_BYTES, ID_PROOF_TYPES } from '@/lib/customer-constants';
import { ObjectId } from './common';
import { PRODUCT_IMAGE_MAX_BYTES, PRODUCT_IMAGE_TYPES } from './product';

/*
 * POST /api/uploads/presign (api-contract §1.4, D-238). The browser sends the file straight to
 * object storage with the returned form; `complete` then checks the bytes on the server.
 */
export const UPLOAD_KINDS = ['product_image', 'booking_photo', 'id_proof'] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

/** Allowed types and size per kind; the presigned policy pins both. */
export const UPLOAD_RULES: Record<UploadKind, { types: readonly string[]; maxBytes: number }> = {
  product_image: { types: PRODUCT_IMAGE_TYPES, maxBytes: PRODUCT_IMAGE_MAX_BYTES },
  booking_photo: { types: PRODUCT_IMAGE_TYPES, maxBytes: PRODUCT_IMAGE_MAX_BYTES },
  id_proof: { types: ID_PROOF_TYPES, maxBytes: ID_PROOF_MAX_BYTES },
};

export const uploadPresignSchema = z
  .object({
    kind: z.enum(UPLOAD_KINDS),
    contentType: z.string().trim().toLowerCase().max(100),
    size: z.number().int('Use whole bytes.').min(1, 'That file is empty.'),
    /** ID proofs only: whose file it is. */
    customerId: ObjectId.optional(),
  })
  .superRefine((v, ctx) => {
    const rule = UPLOAD_RULES[v.kind];
    if (!rule.types.includes(v.contentType)) {
      ctx.addIssue({ code: 'custom', path: ['contentType'], message: v.kind === 'id_proof' ? 'Use a JPG, PNG or PDF file.' : 'Use a JPG, PNG or WebP photo.' });
    }
    if (v.size > rule.maxBytes) ctx.addIssue({ code: 'custom', path: ['size'], message: `Use a file of ${rule.maxBytes / (1024 * 1024)} MB or less.` });
    if (v.kind === 'id_proof' && !v.customerId) ctx.addIssue({ code: 'custom', path: ['customerId'], message: 'Choose the customer first.' });
  });

export type UploadPresignInput = z.infer<typeof uploadPresignSchema>;

/** Upload ids are 32 random hex characters. */
export const UploadId = z.string().regex(/^[a-f0-9]{32}$/, 'Invalid upload id.');
