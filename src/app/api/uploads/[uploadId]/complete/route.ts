import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { completeUpload } from '@/server/uploads';
import { UploadId } from '@/validators/upload';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/uploads/[uploadId]/complete (B3): single use, creator only. Checks the bytes,
 * re-encodes (EXIF and GPS gone), stores the result and deletes the raw upload.
 * Product image → { image: { url, placeholder } }; booking photo → { image: { key, url } }.
 */
export const POST = apiRoute({ permission: 'uploads:create', auth: 'session', params: z.object({ uploadId: UploadId }), rateLimit: { key: 'user', limit: 60, windowSec: 3600, name: 'POST /api/uploads/:uploadId/complete:user' } }, (ctx) =>
  completeUpload(ctx.params.uploadId, ctx)
);
