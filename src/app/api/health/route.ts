import { apiRoute } from '@/server/api-route';
import { pingDb } from '@/server/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/health (B0): the offline banner polls it, so a dead server reads as offline (G-14). */
export const GET = apiRoute({ permission: 'public', auth: 'public' }, async () => {
  await pingDb();
  return { ok: true, time: new Date().toISOString() };
});
