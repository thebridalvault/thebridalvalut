import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { extendBooking, quoteExtend } from '@/server/booking-transitions';
import { extendSchema } from '@/validators/booking';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/bookings/[id]/extend (T3, B5): re-checked in a transaction leaving this booking out; `dryRun` = the fee or the conflict. */
export const POST = apiRoute(
  { permission: 'bookings:extend', auth: 'session', params: z.object({ id: ObjectId }), body: extendSchema, idempotent: ({ body }) => !body.dryRun },
  ({ params, body, actor, req, audit, idempotencyKey }) => (body.dryRun ? quoteExtend(params.id, body) : extendBooking(params.id, body, { actor: userOf(actor), req, audit, idempotencyKey }))
);
