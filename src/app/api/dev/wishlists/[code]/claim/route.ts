import { NextResponse } from 'next/server';
import { z } from 'zod';
import { claim } from '@/lib/dev-wishlist-store';
import { devOnly, fail, parse } from '../../shared';

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const blocked = devOnly();
  if (blocked) return blocked;
  try {
    const { by } = await parse(req, z.object({ by: z.string().min(1).max(80) }));
    return NextResponse.json(claim((await params).code, by));
  } catch (e) {
    return fail(e);
  }
}
