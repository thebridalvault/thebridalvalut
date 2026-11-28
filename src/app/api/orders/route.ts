import { apiRoute, json } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { listOrders } from '@/server/booking-views';
import { createOrder } from '@/server/checkout';
import { afterResponse } from '@/server/email';
import { log } from '@/server/log';
import { sendBookingConfirmation } from '@/server/notifications';
import { bookingCreateSchema, orderListQuerySchema } from '@/validators/booking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/orders (B5): newest first; P-05 and admin search. */
export const GET = apiRoute({ permission: 'orders:read', auth: 'session', query: orderListQuerySchema }, ({ query }) => listOrders(query));

/*
 * POST /api/orders (T1, B5): checkout. Idempotency-Key required; one transaction that locks every
 * product, re-prices on the server and re-checks availability (src/server/checkout.ts). 201 with
 * the bills, or 409 BOOKING_CONFLICT for the loser of a race. A discount over the staff cap needs
 * orders:discount_any, a past start bookings:backdate (checked inside).
 */
export const POST = apiRoute({ permission: 'orders:create', auth: 'session', body: bookingCreateSchema, idempotent: true }, async ({ body, actor, req, audit, idempotencyKey }) => {
  const result = await createOrder(body, { actor: userOf(actor), req, audit, idempotencyKey: idempotencyKey! });
  // B7: the booking confirmation, after the response and at most once per booking (D-339).
  const bookingId = result.rental?.booking.id;
  if (bookingId) await afterResponse(() => sendBookingConfirmation(bookingId).catch(logEmailError));
  return json(result, 201);
});

const logEmailError = (e: unknown) => log('error', 'email.failed', { kind: 'booking-confirmation', error: e instanceof Error ? e.name : 'unknown' });
