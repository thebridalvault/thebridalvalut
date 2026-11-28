import { apiRoute, noContent } from '@/server/api-route';
import { changePassword } from '@/server/account';
import { failures } from '@/server/errors';
import { changePasswordSchema } from '@/validators/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/auth/password/change (B2, prompt): needs the current password; every other device signs out. */
export const POST = apiRoute(
  { permission: 'session:self', auth: 'session', body: changePasswordSchema, rateLimit: { key: 'user', limit: 5, windowSec: 15 * 60 } },
  async ({ actor, body, req, audit }) => {
    if (actor.type !== 'user') throw failures.unauthenticated();
    await changePassword(actor, body, req, audit);
    return noContent();
  }
);
