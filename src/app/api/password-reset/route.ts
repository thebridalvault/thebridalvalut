import { apiRoute, json } from '@/server/api-route';
import { requestPasswordReset } from '@/server/account';
import { writeAudit } from '@/server/audit';
import { RESET_EMAIL_LIMIT } from '@/server/policy';
import { enforce } from '@/server/rate-limit';
import { forgotPasswordSchema } from '@/validators/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/password-reset (B2): always 202 { sent: true }, whether or not the email has an
 * account; a link is emailed only to an active one. 10 per IP and 3 per email per 15 minutes.
 */
export const POST = apiRoute(
  { permission: 'public', auth: 'public', body: forgotPasswordSchema, rateLimit: { key: 'ip', limit: 10, windowSec: 15 * 60 } },
  async ({ body, req, requestId, ip, userAgent }) => {
    await enforce(RESET_EMAIL_LIMIT, body.email);
    await requestPasswordReset(body.email, req, (actor, entry, o) => writeAudit(actor, entry, { ...o, requestId, ip, userAgent }));
    return json({ sent: true }, 202);
  }
);
