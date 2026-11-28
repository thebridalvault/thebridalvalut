import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { refundOrder } from '@/server/orders';
import { refundSchema } from '@/validators/booking';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/orders/[id]/refunds (B5): Admin, recent step-up, Idempotency-Key; capped at what was paid or held; audited in the transaction. */
export const POST = apiRoute(
  { permission: 'orders:refund', auth: 'session', params: z.object({ id: ObjectId }), body: refundSchema, idempotent: true, stepUp: true },
  ({ params, body, actor, audit, idempotencyKey }) => refundOrder(params.id, body, { actor: userOf(actor), audit, idempotencyKey })
);
