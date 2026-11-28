import { apiRoute } from '@/server/api-route';
import { kioskSettingsDto } from '@/server/kiosk';
import { getStoreSettings } from '@/server/settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/kiosk/settings (B6): what the kiosk needs to run. Paired device or an Admin previewing. */
export const GET = apiRoute({ permission: 'kiosk:read', auth: 'session_or_device' }, async () => kioskSettingsDto(await getStoreSettings()));
