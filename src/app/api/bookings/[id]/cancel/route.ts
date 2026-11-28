import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { cancelBooking } from '@/server/booking-transitions';
import { afterResponse } from '@/server/email';
import { log } from '@/server/log';
import { sendCancellationEmail } from '@/server/notifications';
import { cancelSchema } from '@/validators/booking';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/bookings/[id]/cancel (T5, B5): Admin (D-302); money back with it is a refund, so it needs a recent step-up. */
export const POST = apiRoute(
  { permission: 'bookings:cancel', auth: 'session', params: z.object({ id: ObjectId }), body: cancelSchema, idempotent: true, stepUp: ({ body }) => body.refunds.length > 0 },
  async ({ params, body, actor, req, audit, idempotencyKey }) => {
    const detail = await cancelBooking(params.id, body, { actor: userOf(actor), req, audit, idempotencyKey });
    // B7: the cancellation notice with any refund, once per booking.
    await afterResponse(() => sendCancellationEmail(params.id).catch((e: unknown) => log('error', 'email.failed', { kind: 'booking-cancelled', error: e instanceof Error ? e.name : 'unknown' })));
    return detail;
  }
);
