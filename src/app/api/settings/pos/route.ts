import { apiRoute } from '@/server/api-route';
import { getStoreSettings, posSettingsDto } from '@/server/settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/settings/pos (B2, D-127): the register's subset, readable by Staff. */
export const GET = apiRoute({ permission: 'settings:read_pos', auth: 'session' }, async () => posSettingsDto(await getStoreSettings()));
