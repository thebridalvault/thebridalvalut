import { apiRoute } from '@/server/api-route';
import { listSessions } from '@/server/account';
import { failures } from '@/server/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/me/sessions (B2): my signed-in devices. */
export const GET = apiRoute({ permission: 'session:self', auth: 'session' }, async ({ actor }) => {
  if (actor.type !== 'user') throw failures.unauthenticated();
  return listSessions(actor);
});
