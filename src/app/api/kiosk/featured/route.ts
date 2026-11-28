import { apiRoute, json } from '@/server/api-route';
import { kioskFeatured } from '@/server/kiosk';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/kiosk/featured (B6, D-171): the attract slideshow, up to 6 pieces with a photo. */
export const GET = apiRoute({ permission: 'kiosk:read', auth: 'session_or_device' }, async () => json(await kioskFeatured(), 200, { 'cache-control': 'private, max-age=30' }));
