import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { productAvailability } from '@/server/product-availability';
import { ObjectId } from '@/validators/common';
import { availabilityQuerySchema } from '@/validators/product';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/products/[id]/availability?from&to (contract B5, shipped in B3: D-282): booked and cleaning windows with booking ids, free units per day (≤ 400 days). */
export const GET = apiRoute({ permission: 'products:read', auth: 'session', params: z.object({ id: ObjectId }), query: availabilityQuerySchema }, ({ params, query }) =>
  productAvailability(params.id, query.from, query.to)
);
