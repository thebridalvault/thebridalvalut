import { apiRoute } from '@/server/api-route';
import { checkAvailability } from '@/server/product-availability';
import type { CartCheckLine } from '@/lib/availability';
import { availabilityCheckSchema } from '@/validators/booking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/availability/check (contract B5, shipped in B3: D-282). Advisory, no lock: per line
 * the free count and, when short, the conflicting windows and the next free start. A plain read,
 * so no Idempotency-Key; checkout re-checks inside its transaction.
 */
export const POST = apiRoute(
  { permission: 'availability:check', auth: 'session', body: availabilityCheckSchema, rateLimit: { key: 'user', limit: 240, windowSec: 60 } },
  ({ body }) => checkAvailability({ lines: body.lines as CartCheckLine[], excludeBookingId: body.excludeBookingId })
);
