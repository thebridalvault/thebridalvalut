import { apiRoute } from '@/server/api-route';
import { presignUpload } from '@/server/uploads';
import { uploadPresignSchema } from '@/validators/upload';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/uploads/presign (B3, api-contract §1.4): a presigned POST to the private bucket's
 * tmp/<uploadId>, pinned to the type and ≤ 5 MB, valid 5 minutes. The kind's own permission
 * (uploads:product_image, uploads:booking_photo, customers:id_proof_upload) is checked inside.
 */
export const POST = apiRoute({ permission: 'uploads:create', auth: 'session', body: uploadPresignSchema, rateLimit: { key: 'user', limit: 60, windowSec: 3600 } }, (ctx) =>
  presignUpload(ctx.body, ctx)
);
