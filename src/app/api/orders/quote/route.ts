import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { quoteOrder } from '@/server/checkout';
import { orderQuoteSchema } from '@/validators/booking';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/orders/quote (B5): the cart priced from the database and StoreSettings, with per-line
 * availability and the next free start. Nothing is written or held; checkout re-checks under its lock.
 */
export const POST = apiRoute(
  { permission: 'orders:create', auth: 'session', body: orderQuoteSchema, rateLimit: { key: 'user', limit: 120, windowSec: 60 } },
  ({ body, actor, req, audit }) => quoteOrder(body, { actor: userOf(actor), req, audit })
);
