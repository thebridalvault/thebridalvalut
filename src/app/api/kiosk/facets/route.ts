import { apiRoute, json } from '@/server/api-route';
import { kioskFacets } from '@/server/kiosk';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/kiosk/facets (B6): filter options from kiosk-visible products. */
export const GET = apiRoute({ permission: 'kiosk:read', auth: 'session_or_device' }, async () => json(await kioskFacets(), 200, { 'cache-control': 'private, max-age=30' }));
