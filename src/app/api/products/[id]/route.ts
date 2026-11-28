import { z } from 'zod';
import { apiRoute, json } from '@/server/api-route';
import { demand } from '@/server/authorize';
import { ApiFailure } from '@/server/errors';
import { deleteProduct, getProduct, isOutOfServiceOnly, updateProduct } from '@/server/products';
import { ObjectId } from '@/validators/common';
import { productUpdateSchema } from '@/validators/product';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ id: ObjectId });
const etag = (version: number) => ({ etag: `"${version}"` });

/** `If-Match: "7"` (or W/"7", or 7): the version the client edited (the B3 prompt). */
function ifMatchVersion(req: Request): number | undefined {
  const raw = req.headers.get('if-match');
  if (raw === null) return undefined;
  const m = /^(?:W\/)?"?(\d{1,9})"?$/.exec(raw.trim());
  if (!m) throw new ApiFailure('VALIDATION_FAILED', 'The If-Match header isn’t a product version.', { issues: [{ code: 'custom', path: ['headers', 'if-match'], message: 'Send the version you edited.' }] });
  return Number(m[1]);
}

/* GET /api/products/[id] (B3): ETag carries the version for If-Match. */
export const GET = apiRoute({ permission: 'products:read', auth: 'session', params }, async ({ params, actor }) => {
  const r = await getProduct(params.id, actor);
  return json(r, 200, etag(r.product.version));
});

/*
 * PATCH /api/products/[id] (B3). Staff hold only products:set_out_of_service: a body with just
 * status 'out_of_service' + reason + version (+ confirmFutureBookings). Anything more needs
 * products:write. Optimistic lock: the body's `version` (contract) and If-Match (prompt) must
 * agree; a stale one answers 409 STALE_VERSION { current } (D-283).
 */
export const PATCH = apiRoute({ permission: 'products:set_out_of_service', auth: 'session', params, body: productUpdateSchema }, async (ctx) => {
  if (!isOutOfServiceOnly(ctx.body)) await demand(ctx, 'products:write');
  const ifMatch = ifMatchVersion(ctx.req);
  if (ifMatch !== undefined && ifMatch !== ctx.body.version) {
    throw new ApiFailure('VALIDATION_FAILED', 'If-Match and version disagree.', { issues: [{ code: 'custom', path: ['version'], message: 'Send the same version in If-Match and the body.' }] });
  }
  const r = await updateProduct(ctx.params.id, ctx.body, ctx.actor, ctx.audit);
  return json(r, 200, etag(r.product.version));
});

const flag = z.enum(['true', 'false']).optional().transform((v) => v === 'true');

/*
 * DELETE /api/products/[id] (the B3 prompt; no screen yet, D-286). Archives by default
 * (PRODUCTS_HAVE_BOOKINGS unless ?confirmFutureBookings=true); ?hard=true removes a product no
 * order, booking or wishlist has named (PRODUCT_IN_USE otherwise). Admin, with a recent step-up.
 */
export const DELETE = apiRoute(
  { permission: 'products:delete', auth: 'session', params, query: z.object({ hard: flag, confirmFutureBookings: flag }), stepUp: true },
  ({ params, query, actor, audit }) => deleteProduct(params.id, query, actor, audit)
);
