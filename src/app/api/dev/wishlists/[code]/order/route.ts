import { z } from 'zod';
import { markOrdered } from '@/lib/dev-wishlist-store';
import { devOnly, fail, parse } from '../../shared';

/** Links a billed list to its order (the real checkout does this inside its transaction). */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const blocked = devOnly();
  if (blocked) return blocked;
  try {
    const { orderId } = await parse(req, z.object({ orderId: z.string().min(1) }));
    markOrdered((await params).code, orderId);
    return new Response(null, { status: 204 });
  } catch (e) {
    return fail(e);
  }
}
