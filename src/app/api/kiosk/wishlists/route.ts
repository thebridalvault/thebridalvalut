import { apiRoute, json } from '@/server/api-route';
import { createWishlist } from '@/server/wishlists';
import { wishlistCreateSchema } from '@/validators/kiosk';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/kiosk/wishlists (B6, K-05): a paired device only. Idempotency-Key per device; 30 per hour. */
export const POST = apiRoute(
  { permission: 'kiosk:wishlist_create', auth: 'device', body: wishlistCreateSchema, idempotent: true, rateLimit: { key: 'device', limit: 30, windowSec: 60 * 60 } },
  async ({ body, actor, idempotencyKey }) => json(await createWishlist(body, actor.type === 'device' ? actor.id : '', idempotencyKey!), 201)
);
