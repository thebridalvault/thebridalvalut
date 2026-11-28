import { apiRoute } from '@/server/api-route';
import { runSetup } from '@/server/setup';
import { setupSchema } from '@/validators/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/setup (B1): creates the first Admin, once (src/server/setup.ts). The client signs in afterwards. */
export const POST = apiRoute(
  { permission: 'public', auth: 'public', body: setupSchema, rateLimit: { key: 'ip', limit: 5, windowSec: 3600, name: 'setup:ip' } },
  async ({ body, audit }) => {
    await runSetup(body, audit);
    return { ok: true };
  }
);
