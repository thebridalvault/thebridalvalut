import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { mergeCustomer } from '@/server/customers';
import { ObjectId } from '@/validators/common';
import { customerMergeSchema } from '@/validators/customer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/customers/[id]/merge (B4, no screen yet): folds this record into `intoId`. Admin, step-up; audited customer.merge. */
export const POST = apiRoute({ permission: 'customers:merge', auth: 'session', params: z.object({ id: ObjectId }), body: customerMergeSchema, stepUp: true }, ({ params, body, actor, audit }) =>
  mergeCustomer(params.id, body.intoId, actor, audit)
);
