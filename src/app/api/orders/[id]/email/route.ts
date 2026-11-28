import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { emailOrderDocument } from '@/server/notifications';
import { ObjectId } from '@/validators/common';
import { orderEmailSchema } from '@/validators/email';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/orders/[id]/email (P-01 confirmation, AD-11i; B7): a sale's invoice, a rental's
 * receipt, invoice or booking slip, emailed as a 7-day link to a private copy, never attached
 * (D-335). `to` defaults to the customer's address. Audited `order.email` without the address.
 */
export const POST = apiRoute(
  { permission: 'orders:email', auth: 'session', params: z.object({ id: ObjectId }), body: orderEmailSchema, rateLimit: { key: 'user', limit: 30, windowSec: 3600 } },
  ({ params, body, audit, req }) => emailOrderDocument(params.id, body, { audit, req })
);
