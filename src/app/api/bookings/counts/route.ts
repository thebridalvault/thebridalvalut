import { apiRoute } from '@/server/api-route';
import { completeFinishedCleaning } from '@/server/booking-transitions';
import { bookingCounts } from '@/server/booking-views';
import { bookingCountsQuerySchema } from '@/validators/booking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/bookings/counts (D-157, B5): one count per status tab for the list's filters. */
export const GET = apiRoute({ permission: 'bookings:read', auth: 'session', query: bookingCountsQuerySchema }, async ({ query }) => {
  await completeFinishedCleaning();
  return bookingCounts(query);
});
