import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { addOrderPayment } from '@/server/orders';
import { orderPaymentSchema } from '@/validators/booking';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/orders/[id]/payments (B5): a payment against the order or one of its bookings; a receipt when it's for a booking. */
export const POST = apiRoute(
  { permission: 'orders:payment', auth: 'session', params: z.object({ id: ObjectId }), body: orderPaymentSchema, idempotent: true },
  ({ params, body, actor, audit, idempotencyKey }) => addOrderPayment(params.id, body, { actor: userOf(actor), audit, idempotencyKey })
);
