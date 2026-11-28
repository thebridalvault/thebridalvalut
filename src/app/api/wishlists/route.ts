import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { wishlistQueue } from '@/server/wishlists';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* GET /api/wishlists?status=open (B6, P-02): the POS queue, first sent first; phones masked. */
export const GET = apiRoute({ permission: 'wishlists:handle', auth: 'session', query: z.object({ status: z.literal('open').default('open') }) }, () => wishlistQueue());
