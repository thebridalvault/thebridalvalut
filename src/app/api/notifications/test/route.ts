import { apiRoute } from '@/server/api-route';
import { sendTestMessage } from '@/server/notifications/views';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/notifications/test (plan §9): Settings › WhatsApp "send a test message to my number". Admin, step-up, 10 an hour. */
export const POST = apiRoute(
  { permission: 'notifications:test', auth: 'session', stepUp: true, rateLimit: { key: 'user', limit: 10, windowSec: 60 * 60 } },
  ({ actor, audit }) => sendTestMessage(actor.type === 'user' ? actor.id : '', audit)
);
