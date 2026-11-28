import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { completeIdProof } from '@/server/id-proofs';
import { ObjectId } from '@/validators/common';
import { idProofCompleteSchema } from '@/validators/customer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/customers/[id]/id-proofs (B4): finalises a presigned upload; the answer never holds a URL or key. */
export const POST = apiRoute(
  { permission: 'customers:id_proof_upload', auth: 'session', params: z.object({ id: ObjectId }), body: idProofCompleteSchema, rateLimit: { key: 'user', limit: 60, windowSec: 3600 } },
  (ctx) => completeIdProof(ctx.params.id, ctx.body, ctx)
);
