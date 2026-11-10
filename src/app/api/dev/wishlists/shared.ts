import { NextResponse } from 'next/server';
import type { z } from 'zod';
import { DevWishlistError } from '@/lib/dev-wishlist-store';

/*
 * Dev-only wishlist routes (D-187): the mock services call these so a kiosk tablet and the POS
 * share lists. Not part of the real API (api-contract §3.8 is): in live mode they don't exist.
 */
export const devOnly = () => (process.env.NEXT_PUBLIC_API_MODE === 'live' ? NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, { status: 404 }) : null);

/** The api-contract §1 error envelope, so the client's http layer turns it into an ApiError. */
export function fail(e: unknown) {
  if (e instanceof DevWishlistError) return NextResponse.json({ error: { code: e.code, message: e.message, details: e.details } }, { status: e.status });
  console.error(e);
  return NextResponse.json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side. Try again in a moment.' } }, { status: 500 });
}

export async function parse<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  const body: unknown = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new DevWishlistError('VALIDATION_FAILED', parsed.error.issues[0]?.message ?? 'Check the details.', 400, { issues: parsed.error.issues });
  return parsed.data;
}
