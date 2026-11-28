import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { customerBookings } from '@/server/customers';
import { ObjectId, Page } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/customers/[id]/bookings (the B4 prompt): the customer's bookings, newest start first. */
export const GET = apiRoute({ permission: 'bookings:read', auth: 'session', params: z.object({ id: ObjectId }), query: Page }, ({ params, query }) =>
  customerBookings(params.id, query.page, query.pageSize)
);
