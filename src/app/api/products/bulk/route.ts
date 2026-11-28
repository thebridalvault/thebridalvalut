import { apiRoute } from '@/server/api-route';
import { bulkProducts } from '@/server/products';
import { productBulkSchema } from '@/validators/product';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/products/bulk (B3, D-100): activate, deactivate or set a category; audited per product. */
export const POST = apiRoute({ permission: 'products:write', auth: 'session', body: productBulkSchema }, ({ body, audit }) => bulkProducts(body, audit));
