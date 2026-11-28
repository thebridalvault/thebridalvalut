import { apiRoute } from '@/server/api-route';
import { revokeOtherSessions } from '@/server/account';
import { failures } from '@/server/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/me/sessions/revoke-others (B2): sign out everywhere but here. */
export const POST = apiRoute({ permission: 'session:self', auth: 'session' }, async ({ actor, audit }) => {
  if (actor.type !== 'user') throw failures.unauthenticated();
  return revokeOtherSessions(actor, audit);
});
