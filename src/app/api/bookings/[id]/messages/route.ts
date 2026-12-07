import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { bookingMessages, markRepliesSeen } from '@/server/notifications/views';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/bookings/[id]/messages (plan §9): the booking's WhatsApp messages with the amounts sent, and the customer's replies (marked seen once read). */
export const GET = apiRoute({ permission: 'notifications:read', auth: 'session', params: z.object({ id: ObjectId }) }, async ({ params, actor }) => {
  const messages = await bookingMessages(params.id);
  if (actor.type === 'user' && messages.replies.some((r) => !r.seen)) await markRepliesSeen(params.id, actor.id);
  return messages;
});
