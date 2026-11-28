import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { customerDuplicates } from '@/server/customers';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/customers/[id]/duplicates (B4, D-156): same phone (last 10 digits) or email, on the blind indexes. */
export const GET = apiRoute({ permission: 'customers:read', auth: 'session', params: z.object({ id: ObjectId }) }, ({ params }) => customerDuplicates(params.id));
