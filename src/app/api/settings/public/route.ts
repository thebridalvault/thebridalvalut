import { apiRoute, json } from '@/server/api-route';
import { getStoreSettings, publicSettingsDto } from '@/server/settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/settings/public (B2): store name, currency, locale, timezone, terms version. Cached 60 s. */
export const GET = apiRoute({ permission: 'public', auth: 'public' }, async () => json(publicSettingsDto(await getStoreSettings()), 200, { 'cache-control': 'public, max-age=60' }));
