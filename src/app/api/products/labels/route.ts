import { apiRoute } from '@/server/api-route';
import { productLabels } from '@/server/products';
import { productLabelsQuerySchema } from '@/validators/product';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/products/labels?ids= (the B3 prompt, D-287): SKU, name, barcode and prices for up to 100 products. */
export const GET = apiRoute({ permission: 'products:read', auth: 'session', query: productLabelsQuerySchema }, ({ query }) => productLabels(query.ids));
