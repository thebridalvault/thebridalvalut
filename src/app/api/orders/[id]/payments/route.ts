import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { afterResponse } from '@/server/email';
import { sendDueFor } from '@/server/notifications/worker';
import { addOrderPayment } from '@/server/orders';
import { orderPaymentSchema } from '@/validators/booking';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/orders/[id]/payments (B5): a payment against the order or one of its bookings; a receipt when it's for a booking. */
export const POST = apiRoute(
  { permission: 'orders:payment', auth: 'session', params: z.object({ id: ObjectId }), body: orderPaymentSchema, idempotent: true },
  async ({ params, body, actor, audit, idempotencyKey }) => {
    const result = await addOrderPayment(params.id, body, { actor: userOf(actor), audit, idempotencyKey });
    // "Payment received" on WhatsApp, queued with the payment, sent after the response.
    await afterResponse(() => sendDueFor({ orderIds: [params.id] }));
    return result;
  }
);
