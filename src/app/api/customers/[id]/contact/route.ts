import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { customerContact } from '@/server/customers';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/customers/[id]/contact (the B4 prompt): full phone, email and address; every call audited (critical) first. */
export const GET = apiRoute(
  { permission: 'customers:read_pii', auth: 'session', params: z.object({ id: ObjectId }), rateLimit: { key: 'user', limit: 120, windowSec: 3600 } },
  ({ params, audit }) => customerContact(params.id, audit)
);
