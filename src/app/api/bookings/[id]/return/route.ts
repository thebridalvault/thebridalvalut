import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { quoteReturn, returnBooking } from '@/server/booking-transitions';
import { afterResponse } from '@/server/email';
import { sendDueFor } from '@/server/notifications/worker';
import { returnSchema } from '@/validators/booking';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/bookings/[id]/return (T6/T6a, B5): condition per item, late days and fee from
 * StoreSettings, deposit settlement (D-196). `dryRun` answers the quote and needs no key.
 */
export const POST = apiRoute(
  { permission: 'bookings:return', auth: 'session', params: z.object({ id: ObjectId }), body: returnSchema, idempotent: ({ body }) => !body.dryRun },
  async ({ params, body, actor, req, audit, idempotencyKey }) => {
    const ctx = { actor: userOf(actor), req, audit, idempotencyKey };
    if (body.dryRun) return quoteReturn(params.id, body, ctx);
    const detail = await returnBooking(params.id, body, ctx);
    // The final return: "return completed" with the final bill on WhatsApp, after the response.
    await afterResponse(() => sendDueFor({ bookingIds: [params.id] }));
    return detail;
  }
);
