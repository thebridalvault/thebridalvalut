import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { completeBooking } from '@/server/booking-transitions';
import { completeSchema } from '@/validators/booking';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/bookings/[id]/complete (T7, B5): returned → completed; ending cleaning early needs a note. */
export const POST = apiRoute({ permission: 'bookings:complete', auth: 'session', params: z.object({ id: ObjectId }), body: completeSchema }, ({ params, body, actor, req, audit }) =>
  completeBooking(params.id, body, { actor: userOf(actor), req, audit })
);
