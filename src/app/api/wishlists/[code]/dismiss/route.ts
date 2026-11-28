import { apiRoute } from '@/server/api-route';
import { userOf } from '@/server/authorize';
import { dismissWishlist } from '@/server/wishlists';
import { codeParams } from '../shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* POST /api/wishlists/[code]/dismiss (B6): open → dismissed (the customer left). 204. */
export const POST = apiRoute({ permission: 'wishlists:handle', auth: 'session', params: codeParams }, ({ params, actor, audit }) => dismissWishlist(params.code, userOf(actor).id, audit));
