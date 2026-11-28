import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { presignIdProof } from '@/server/id-proofs';
import { ObjectId } from '@/validators/common';
import { idProofPresignSchema } from '@/validators/customer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/customers/[id]/id-proofs/presign (the B4 prompt): a presigned POST to the private bucket, JPG/PNG/PDF ≤ 5 MB, 5 minutes. */
export const POST = apiRoute(
  { permission: 'customers:id_proof_upload', auth: 'session', params: z.object({ id: ObjectId }), body: idProofPresignSchema, rateLimit: { key: 'user', limit: 60, windowSec: 3600 } },
  (ctx) => presignIdProof(ctx.params.id, ctx.body, ctx)
);
