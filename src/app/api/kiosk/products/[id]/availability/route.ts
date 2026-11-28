import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { kioskAvailability } from '@/server/kiosk';
import { ObjectId } from '@/validators/common';
import { kioskAvailabilityQuerySchema } from '@/validators/kiosk';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/kiosk/products/[id]/availability?from&to (B6, D-166): free, booked or not rentable; nothing else. */
export const GET = apiRoute(
  { permission: 'kiosk:read', auth: 'session_or_device', params: z.object({ id: ObjectId }), query: kioskAvailabilityQuerySchema, rateLimit: { key: 'device', limit: 60, windowSec: 60 } },
  ({ params, query }) => kioskAvailability(params.id, query.from, query.to)
);
