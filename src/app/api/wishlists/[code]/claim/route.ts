import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { claimWishlist } from '@/server/wishlists';
import { codeParams } from '../shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/wishlists/[code]/claim (B6): atomic open → claimed. WISHLIST_CLAIMED, WISHLIST_EXPIRED, INVALID_TRANSITION. */
export const POST = apiRoute({ permission: 'wishlists:handle', auth: 'session', params: codeParams }, ({ params, actor, audit }) => claimWishlist(params.code, userOf(actor).id, audit));
