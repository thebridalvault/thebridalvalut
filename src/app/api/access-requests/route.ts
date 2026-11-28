import { apiRoute, json } from '@/server/api-route';
import { requestAccess } from '@/server/account';
import { writeAudit } from '@/server/audit';
import { ACCESS_REQUEST_EMAIL_LIMIT } from '@/server/policy';
import { enforce } from '@/server/rate-limit';
import { accessRequestSchema } from '@/validators/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/access-requests (D-344): always 202 { sent: true }; every active admin is emailed
 * unless the email already has an account. 5 per IP an hour and 1 per email a day.
 */
export const POST = apiRoute(
  { permission: 'public', auth: 'public', body: accessRequestSchema, rateLimit: { key: 'ip', limit: 5, windowSec: 60 * 60 } },
  async ({ body, req, requestId, ip, userAgent }) => {
    await enforce(ACCESS_REQUEST_EMAIL_LIMIT, body.email);
    await requestAccess(body, req, (actor, entry, o) => writeAudit(actor, entry, { ...o, requestId, ip, userAgent }));
    return json({ sent: true }, 202);
  }
);
