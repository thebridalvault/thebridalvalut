import { apiRoute, json } from '@/server/api-route';
import { failures } from '@/server/errors';
import { inviteUser, listUsers } from '@/server/users';
import { inviteUserSchema, userListQuerySchema } from '@/validators/user';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/users (B2, AD-06) */
export const GET = apiRoute({ permission: 'users:manage', auth: 'session', query: userListQuerySchema }, async ({ query }) => listUsers(query));

/*
 * POST /api/users (B2): invite someone; the link is returned once (D-79) and emailed. Inviting an
 * Admin needs a step-up, like making someone one (B8, D-357).
 */
export const POST = apiRoute({ permission: 'users:manage', auth: 'session', body: inviteUserSchema, stepUp: ({ body }) => body.role === 'admin' }, async ({ actor, body, req, audit }) => {
  if (actor.type !== 'user') throw failures.unauthenticated();
  return json(await inviteUser(body, actor, req, audit), 201);
});
