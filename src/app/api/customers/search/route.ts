import { apiRoute } from '@/server/api-route';
import { listCustomers } from '@/server/customers';
import { customerListQuerySchema } from '@/validators/customer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/customers/search (B8, D-359): GET /api/customers with the query in the body, so a whole
 * phone number or email never sits in a URL (platform request logs, proxies, browser history). A
 * read: no Idempotency-Key, nothing audited.
 */
export const POST = apiRoute({ permission: 'customers:read', auth: 'session', body: customerListQuerySchema }, ({ body }) => listCustomers(body));
