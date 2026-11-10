import { z } from 'zod';
import { dismiss } from '@/lib/dev-wishlist-store';
import { devOnly, fail, parse } from '../../shared';

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const blocked = devOnly();
  if (blocked) return blocked;
  try {
    const { by } = await parse(req, z.object({ by: z.string().min(1).max(80) }));
    dismiss((await params).code, by);
    return new Response(null, { status: 204 });
  } catch (e) {
    return fail(e);
  }
}
