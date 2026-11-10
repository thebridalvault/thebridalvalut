import { NextResponse } from 'next/server';
import { z } from 'zod';
import { create, DevWishlistError, queue } from '@/lib/dev-wishlist-store';
import { wishlistCreateSchema } from '@/validators/kiosk';
import { devOnly, fail, parse } from './shared';

/** The POS queue: open lists in send order (D-186, D-188). */
export function GET() {
  return devOnly() ?? NextResponse.json({ items: queue() });
}

const body = z.object({ input: wishlistCreateSchema, ttlHours: z.number().int().min(1).max(720) });

/** Kiosk "Send to staff". Products are checked by the caller against its mock DB. */
export async function POST(req: Request) {
  const blocked = devOnly();
  if (blocked) return blocked;
  try {
    const key = req.headers.get('Idempotency-Key');
    if (!key) throw new DevWishlistError('VALIDATION_FAILED', 'Missing Idempotency-Key.', 400);
    const { input, ttlHours } = await parse(req, body);
    const w = create(input, key, ttlHours);
    return NextResponse.json({ code: w.code, qrPayload: `TBV-WL:${w.code}`, expiresAt: w.expiresAt }, { status: 201 });
  } catch (e) {
    return fail(e);
  }
}
