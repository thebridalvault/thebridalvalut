import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { eraseCustomer, getCustomerProfile, updateCustomer } from '@/server/customers';
import { ObjectId } from '@/validators/common';
import { customerUpdateSchema } from '@/validators/customer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ id: ObjectId });

/* GET /api/customers/[id] (B4): the profile, contact masked, ID proofs as metadata only. */
export const GET = apiRoute({ permission: 'customers:read', auth: 'session', params }, ({ params }) => getCustomerProfile(params.id));

/* PATCH /api/customers/[id] (B4): audited customer.update with the field names only. */
export const PATCH = apiRoute({ permission: 'customers:write', auth: 'session', params, body: customerUpdateSchema }, ({ params, body, actor, audit }) =>
  updateCustomer(params.id, body, actor, audit)
);

/*
 * DELETE /api/customers/[id] (B4 erasure, no screen yet): anonymises the record and deletes its ID
 * proofs; orders, bookings and payments stay for settings.privacy.financialRetentionYears (D-295).
 * Admin, with a recent step-up.
 */
export const DELETE = apiRoute({ permission: 'customers:delete', auth: 'session', params, stepUp: true }, ({ params, audit }) => eraseCustomer(params.id, audit));
