import { apiRoute, json } from '@/server/api-route';
import { kioskCatalogue } from '@/server/kiosk';
import { kioskCatalogueQuerySchema } from '@/validators/kiosk';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/kiosk/catalogue (B6, D-165): kiosk-visible products, public fields only. */
export const GET = apiRoute({ permission: 'kiosk:read', auth: 'session_or_device', query: kioskCatalogueQuerySchema }, async ({ query }) =>
  json(await kioskCatalogue(query), 200, { 'cache-control': 'private, max-age=30' })
);
