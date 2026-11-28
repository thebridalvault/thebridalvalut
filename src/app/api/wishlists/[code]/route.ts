import { apiRoute } from '@/server/api-route';
import { ApiFailure } from '@/server/errors';
import { getWishlist } from '@/server/wishlists';
import { WISHLIST_CODE_PATTERN } from '@/validators/kiosk';
import { codeParams } from './shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/wishlists/[code] (B6, P-02): the list with its items. 30 misses per staff member per 15 min; audited. */
export const GET = apiRoute({ permission: 'wishlists:handle', auth: 'session', params: codeParams }, ({ params, actor, audit }) => {
  if (!WISHLIST_CODE_PATTERN.test(params.code)) throw new ApiFailure('WISHLIST_NOT_FOUND', 'Wishlist codes are 6 letters and digits, like K7M2QX.');
  return getWishlist(params.code, actor, audit);
});
