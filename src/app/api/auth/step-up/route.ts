import { apiRoute } from '@/server/api-route';
import { stepUp } from '@/server/account';
import { failures } from '@/server/errors';
import { stepUpSchema } from '@/validators/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/auth/step-up (B2, D-232): the password again unlocks sensitive actions on this device for 5 minutes. */
export const POST = apiRoute(
  { permission: 'session:self', auth: 'session', body: stepUpSchema, rateLimit: { key: 'user', limit: 5, windowSec: 15 * 60 } },
  async ({ actor, body, audit }) => {
    if (actor.type !== 'user') throw failures.unauthenticated();
    return stepUp(actor, body, audit);
  }
);
