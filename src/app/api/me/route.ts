import { apiRoute } from '@/server/api-route';
import { failures } from '@/server/errors';
import { userProfile } from '@/server/guard';
import { permissionsOf } from '@/server/permissions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/me (B1): the signed-in user and what their role may do (role from the database). */
export const GET = apiRoute({ permission: 'session:self', auth: 'session' }, async ({ actor }) => {
  if (actor.type !== 'user') throw failures.unauthenticated();
  const profile = await userProfile(actor.id);
  if (!profile) throw failures.unauthenticated();
  return {
    id: actor.id,
    ...profile,
    role: actor.role,
    permissions: [...permissionsOf(actor.role)].filter((p) => p !== 'public').sort(),
  };
});
