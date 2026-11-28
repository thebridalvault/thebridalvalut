import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { pickupBooking } from '@/server/booking-transitions';
import { pickupSchema } from '@/validators/booking';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/bookings/[id]/pickup (T4, B5): reserved → picked_up; balance rules, photo keys, early pickup re-checked under the lock. */
export const POST = apiRoute(
  { permission: 'bookings:pickup', auth: 'session', params: z.object({ id: ObjectId }), body: pickupSchema, idempotent: true },
  ({ params, body, actor, req, audit, idempotencyKey }) => pickupBooking(params.id, body, { actor: userOf(actor), req, audit, idempotencyKey })
);
