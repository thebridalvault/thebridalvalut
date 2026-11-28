import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { linkInfo } from '@/server/account';
import { tokenPurposeQuerySchema } from '@/validators/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/invites/[token]?purpose=invite|reset (B2): is this link still good? The email is masked (D-271). */
export const GET = apiRoute(
  { permission: 'public', auth: 'public', params: z.object({ token: z.string().max(256) }), query: tokenPurposeQuerySchema, rateLimit: { key: 'ip', limit: 30, windowSec: 15 * 60 } },
  async ({ params, query }) => linkInfo(params.token, query.purpose)
);
