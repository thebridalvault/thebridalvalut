import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { getOrder } from '@/server/booking-views';
import { ObjectId } from '@/validators/common';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/orders/[id] (B5): the order, its payments and its bookings. */
export const GET = apiRoute({ permission: 'orders:read', auth: 'session', params: z.object({ id: ObjectId }) }, ({ params }) => getOrder(params.id));
