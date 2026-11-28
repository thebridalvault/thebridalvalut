import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { editBookingDates } from '@/server/booking-transitions';
import { bookingDatesSchema } from '@/validators/booking';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* PATCH /api/bookings/[id]/dates (T2, B5, no UI): a reserved booking's dates, re-checked under the product lock. */
export const PATCH = apiRoute(
  { permission: 'bookings:edit_dates', auth: 'session', params: z.object({ id: ObjectId }), body: bookingDatesSchema, idempotent: true },
  ({ params, body, actor, req, audit, idempotencyKey }) => editBookingDates(params.id, body, { actor: userOf(actor), req, audit, idempotencyKey })
);
