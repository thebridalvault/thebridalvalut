import { z } from 'zod';
import { apiRoute, noContent } from '@/server/api-route';
import { failures } from '@/server/errors';
import { revokeLink, sendLink } from '@/server/users';
import { ObjectId } from '@/validators/common';
import { sendInviteSchema } from '@/validators/user';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ id: ObjectId });

/*
 * POST /api/users/[id]/invite (B2): a fresh invite or reset link; the old one stops working. A reset
 * link sets that person's password, so it needs a step-up (B8, D-357).
 */
export const POST = apiRoute(
  { permission: 'users:manage', auth: 'session', params, body: sendInviteSchema, rateLimit: { key: 'user', limit: 20, windowSec: 60 * 60 }, stepUp: ({ body }) => body.purpose === 'reset' },
  async ({ actor, params, body, req, audit }) => {
    if (actor.type !== 'user') throw failures.unauthenticated();
    return sendLink(params.id, body.purpose, actor, req, audit);
  }
);

/* DELETE /api/users/[id]/invite (B2, D-82): the pending link stops working. */
export const DELETE = apiRoute({ permission: 'users:manage', auth: 'session', params }, async ({ params, audit }) => {
  await revokeLink(params.id, audit);
  return noContent();
});
