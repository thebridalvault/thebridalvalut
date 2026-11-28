import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { idProofLink, removeIdProof } from '@/server/id-proofs';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ id: ObjectId, proofId: ObjectId });

/* GET …/id-proofs/[proofId] (B4): a 5-minute signed link; also needs customers:read_pii; every call audited (critical) first. */
export const GET = apiRoute({ permission: 'customers:id_proof_view', auth: 'session', params, rateLimit: { key: 'user', limit: 30, windowSec: 3600 } }, (ctx) =>
  idProofLink(ctx.params.id, ctx.params.proofId, ctx)
);

/* DELETE …/id-proofs/[proofId] (B4): Admin, step-up; audited customer.id_proof.remove, then the file goes. */
export const DELETE = apiRoute({ permission: 'customers:id_proof_delete', auth: 'session', params, stepUp: true }, (ctx) => removeIdProof(ctx.params.id, ctx.params.proofId, ctx));
