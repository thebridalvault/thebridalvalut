import { z } from 'zod';
import { apiRoute, json } from '@/server/api-route';
import { kioskProduct } from '@/server/kiosk';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/kiosk/products/[id] (B6): one kiosk-visible product, public fields only; NOT_FOUND otherwise. */
export const GET = apiRoute({ permission: 'kiosk:read', auth: 'session_or_device', params: z.object({ id: ObjectId }) }, async ({ params }) =>
  json(await kioskProduct(params.id), 200, { 'cache-control': 'private, max-age=30' })
);
