import { z } from 'zod';
import { apiRoute, noContent } from '@/server/api-route';
import { failures } from '@/server/errors';
import { deleteUser, updateUser } from '@/server/users';
import { ObjectId } from '@/validators/common';
import { updateUserSchema } from '@/validators/user';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ id: ObjectId });

/* PATCH /api/users/[id] (B2): role, status or name. Step-up when role or status is sent (D-232). */
export const PATCH = apiRoute(
  { permission: 'users:manage', auth: 'session', params, body: updateUserSchema, stepUp: ({ body }) => body.role !== undefined || body.status !== undefined },
  async ({ actor, params, body, audit }) => {
    if (actor.type !== 'user') throw failures.unauthenticated();
    return updateUser(params.id, body, actor, audit);
  }
);

/* DELETE /api/users/[id] (D-321): removes an invite, or erases a former team member's details. Step-up. */
export const DELETE = apiRoute({ permission: 'users:manage', auth: 'session', params, stepUp: true }, async ({ actor, params, audit }) => {
  if (actor.type !== 'user') throw failures.unauthenticated();
  await deleteUser(params.id, actor, audit);
  return noContent();
});
