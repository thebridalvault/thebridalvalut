import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { afterResponse } from '@/server/email';
import { sendDueFor } from '@/server/notifications/worker';
import { voidOrder } from '@/server/orders';
import { ObjectId } from '@/validators/common';
import { voidSchema } from '@/validators/booking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/orders/[id]/void (E26, B5, no UI): Admin, step-up; the number stays, reserved bookings are cancelled. */
export const POST = apiRoute(
  { permission: 'orders:void', auth: 'session', params: z.object({ id: ObjectId }), body: voidSchema, idempotent: true, stepUp: true },
  async ({ params, body, actor, audit, idempotencyKey }) => {
    const result = await voidOrder(params.id, body, { actor: userOf(actor), audit, idempotencyKey });
    await afterResponse(() => sendDueFor({ orderIds: [params.id] }));
    return result;
  }
);
