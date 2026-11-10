import { NextResponse } from 'next/server';
import { get } from '@/lib/dev-wishlist-store';
import { devOnly, fail } from '../shared';

export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const blocked = devOnly();
  if (blocked) return blocked;
  try {
    return NextResponse.json({ wishlist: get((await params).code) });
  } catch (e) {
    return fail(e);
  }
}
