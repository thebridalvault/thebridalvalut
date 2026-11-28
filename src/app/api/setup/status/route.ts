import { apiRoute } from '@/server/api-route';
import { setupAvailable } from '@/server/setup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/setup/status (B1): whether /setup can still create the first Admin. */
export const GET = apiRoute({ permission: 'public', auth: 'public', rateLimit: { key: 'ip', limit: 30, windowSec: 60, name: 'setup-status:ip' } }, async () => ({
  needsSetup: await setupAvailable(),
}));
