import { apiRoute } from '@/server/api-route';
import { sendTestEmail } from '@/server/notifications';
import { emailTestSchema } from '@/validators/email';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/emails/test (AD-13, B7, Admin): the template with sample data and "[Test]" in the subject; 10 an hour. */
export const POST = apiRoute(
  { permission: 'emails:test', auth: 'session', body: emailTestSchema, rateLimit: { key: 'user', limit: 10, windowSec: 3600 } },
  ({ body, audit, req }) => sendTestEmail(body.template, body.to, { audit, req })
);
