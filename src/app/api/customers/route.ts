import { apiRoute } from '@/server/api-route';
import { createCustomer, listCustomers } from '@/server/customers';
import { customerCreateSchema, customerListGetSchema } from '@/validators/customer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/customers (B4): name contains; masked contact. A phone number or email goes to POST /api/customers/search (B8, D-359). */
export const GET = apiRoute({ permission: 'customers:read', auth: 'session', query: customerListGetSchema }, ({ query }) => listCustomers(query));

/* POST /api/customers (B4): DUPLICATE_PHONE on the same last 10 digits (unique index); audited customer.create. */
export const POST = apiRoute({ permission: 'customers:write', auth: 'session', body: customerCreateSchema }, ({ body, audit }) => createCustomer(body, audit));
