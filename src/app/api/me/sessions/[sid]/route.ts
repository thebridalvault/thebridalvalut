import { z } from 'zod';
import { apiRoute, noContent } from '@/server/api-route';
import { revokeOwnSession } from '@/server/account';
import { failures } from '@/server/errors';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* DELETE /api/me/sessions/[sid] (B2): sign one of my devices out. */
export const DELETE = apiRoute({ permission: 'session:self', auth: 'session', params: z.object({ sid: ObjectId }) }, async ({ actor, params, audit }) => {
  if (actor.type !== 'user') throw failures.unauthenticated();
  await revokeOwnSession(actor, params.sid, audit);
  return noContent();
});
