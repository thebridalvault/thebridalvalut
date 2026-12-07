import { z } from 'zod';
import { apiRoute, json } from '@/server/api-route';
import { afterResponse } from '@/server/email';
import { resendNotification } from '@/server/notifications/views';
import { sendNow } from '@/server/notifications/worker';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/notifications/[id]/resend (plan §9): Admin and Staff. A new message with an explicit
 * key per Idempotency-Key, so a double click is one message (replayed) and a resend while one is
 * still waiting is 409. Sent after the response; consent and amounts are re-checked as of now.
 */
export const POST = apiRoute(
  { permission: 'notifications:resend', auth: 'session', params: z.object({ id: ObjectId }), idempotent: true, rateLimit: { key: 'user', limit: 60, windowSec: 60 * 60 } },
  async ({ params, actor, audit, idempotencyKey }) => {
    const n = await resendNotification(params.id, { actorId: actor.type === 'user' ? actor.id : '', idempotencyKey: idempotencyKey!, audit });
    if (n.status === 'queued') await afterResponse(() => sendNow([n.id]));
    return json(n, 201);
  }
);
