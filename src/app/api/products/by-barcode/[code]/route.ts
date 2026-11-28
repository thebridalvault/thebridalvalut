import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { productByBarcode } from '@/server/products';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/products/by-barcode/[code] (B3): the scanner lookup; UNKNOWN_BARCODE { code } on a miss. */
export const GET = apiRoute({ permission: 'products:read', auth: 'session', params: z.object({ code: z.string().min(1).max(128) }) }, ({ params, actor }) =>
  productByBarcode(params.code, actor)
);
