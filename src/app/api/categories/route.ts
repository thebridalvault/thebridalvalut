import { apiRoute } from '@/server/api-route';
import { createCategory, listCategories } from '@/server/categories';
import { categoryInputSchema } from '@/validators/category';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/categories (B3): every category with its count of non-archived products. */
export const GET = apiRoute({ permission: 'categories:read', auth: 'session' }, () => listCategories());

/* POST /api/categories (B3): DUPLICATE_CATEGORY ignoring case; audited. */
export const POST = apiRoute({ permission: 'categories:write', auth: 'session', body: categoryInputSchema }, ({ body, audit }) => createCategory(body, audit));
