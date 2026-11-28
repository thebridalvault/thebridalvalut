import { apiRoute } from '@/server/api-route';
import { createProduct, listProducts } from '@/server/products';
import { productCreateSchema, productListQuerySchema } from '@/validators/product';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/products (B3): search, filters, free-for-dates; by name; cost price only with products:read_cost. */
export const GET = apiRoute({ permission: 'products:read', auth: 'session', query: productListQuerySchema }, ({ query, actor }) => listProducts(query, actor));

/* POST /api/products (B3): photos must be ones we stored; audited product.create. */
export const POST = apiRoute({ permission: 'products:write', auth: 'session', body: productCreateSchema }, ({ body, actor, audit }) => createProduct(body, actor, audit));
