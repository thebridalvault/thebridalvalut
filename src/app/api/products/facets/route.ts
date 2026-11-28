import { apiRoute } from '@/server/api-route';
import { productFacets } from '@/server/products';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/products/facets (B3, D-101): the sizes and colours the filters offer. */
export const GET = apiRoute({ permission: 'products:read', auth: 'session' }, () => productFacets());
