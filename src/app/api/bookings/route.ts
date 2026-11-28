import { apiRoute } from '@/server/api-route';
import { completeFinishedCleaning } from '@/server/booking-transitions';
import { listBookings } from '@/server/booking-views';
import { bookingListQuerySchema } from '@/validators/booking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * GET /api/bookings (B5): the list, the calendar (`from`/`to`), product history, dashboard. Bookings
 * whose cleaning days have passed are completed first (T7a, at most once a minute per instance).
 */
export const GET = apiRoute({ permission: 'bookings:read', auth: 'session', query: bookingListQuerySchema }, async ({ query }) => {
  await completeFinishedCleaning();
  return listBookings(query);
});
