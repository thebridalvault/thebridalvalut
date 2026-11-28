import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { completeFinishedCleaning, updateBookingNotes } from '@/server/booking-transitions';
import { bookingDetail } from '@/server/booking-views';
import { bookingNotesSchema } from '@/validators/booking';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ id: ObjectId });

/* GET /api/bookings/[id] (B5): booking, payments, receipts, returns, history, collisions; photos presigned for 15 minutes. */
export const GET = apiRoute({ permission: 'bookings:read', auth: 'session', params }, async ({ params }) => {
  await completeFinishedCleaning();
  return bookingDetail(params.id);
});

/* PATCH /api/bookings/[id] (B5): staff notes (D-148), audited. */
export const PATCH = apiRoute({ permission: 'bookings:notes', auth: 'session', params, body: bookingNotesSchema }, ({ params, body, actor, req, audit }) =>
  updateBookingNotes(params.id, body.notes, { actor: userOf(actor), req, audit })
);
