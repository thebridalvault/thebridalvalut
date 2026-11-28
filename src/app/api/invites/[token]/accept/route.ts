import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { acceptLink } from '@/server/account';
import { writeAudit } from '@/server/audit';
import { acceptTokenSchema } from '@/validators/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/invites/[token]/accept (B2): sets the password from an invite (then the client signs in)
 * or a reset link (every device signs out). Single use; the purpose must match the link.
 */
export const POST = apiRoute(
  { permission: 'public', auth: 'public', params: z.object({ token: z.string().max(256) }), body: acceptTokenSchema, rateLimit: { key: 'ip', limit: 10, windowSec: 15 * 60 } },
  async ({ params, body, req, requestId, ip, userAgent }) => acceptLink(params.token, body, req, (actor, entry, o) => writeAudit(actor, entry, { ...o, requestId, ip, userAgent }))
);
