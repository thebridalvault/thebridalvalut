import { reset } from '@/lib/dev-wishlist-store';
import { devOnly } from '../shared';

/** Dev only: back to the seeded lists, so each e2e run starts from the same queue. */
export function POST() {
  const blocked = devOnly();
  if (blocked) return blocked;
  reset();
  return new Response(null, { status: 204 });
}
