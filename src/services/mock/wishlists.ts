import type { DevQueueRow, DevWishlist, DevEarlier } from '@/lib/dev-wishlist-store';
import { WISHLIST_CODE_PATTERN } from '@/validators/booking';
import type { WishlistCreateInput } from '@/validators/kiosk';
import { ApiError } from '../errors';
import { http } from '../http';
import type { ProductDTO, WishlistCreated, WishlistDTO, WishlistQueueEntry } from '../types';
import type { WishlistsService } from '../wishlists';
import { currentActor, mockDb } from './db';
import { IMAGE_PLACEHOLDERS } from './image-placeholders';
import { clone, simulate } from './scenario';

/*
 * Wishlists in mock mode (P-02, the POS queue, K-05). The lists themselves live in the dev server's
 * memory (`/api/dev/wishlists`, D-187), so a kiosk tablet and the POS computer share them; product
 * details come from this tab's mock DB, as the real handler joins them from Products. Seeded codes:
 *   R4TD9P  Aditi Rao (a customer on file), open, three items, first in the queue
 *   K7M2QX  Ananya Iyer (a new number), open, two items now unavailable (E12), a note, and the veil
 *           Aditi asked for first (D-188)
 *   EXP4RD  expired (WISHLIST_EXPIRED)
 *   TKN8WS  already loaded by another staff member (WISHLIST_CLAIMED, E14)
 * Any other well-formed code is WISHLIST_NOT_FOUND.
 */

const BASE = '/api/dev/wishlists';
const path = (code: string) => `${BASE}/${encodeURIComponent(code.trim().toUpperCase())}`;

/** Shown greyed out when it can't be added (E12): inactive, nothing left, or not offered that way any more. */
function itemState(p: ProductDTO, mode: 'rent' | 'sale'): { available: boolean; reason?: string } {
  if (p.status === 'out_of_service') return { available: false, reason: 'Out of service' };
  if (p.status !== 'active') return { available: false, reason: 'No longer stocked' };
  if (p.usableQty < 1) return { available: false, reason: 'Sold out' };
  if (mode === 'rent' && !p.rentable) return { available: false, reason: 'No longer for rent' };
  if (mode === 'sale' && !p.sellable) return { available: false, reason: 'No longer for sale' };
  return { available: true };
}

const product = (id: string) => mockDb().products.find((p) => p.id === id);

const dto = (w: DevWishlist): WishlistDTO =>
  clone({ code: w.code, customerName: w.customerName, phone: w.phone, ...(w.eventDate ? { eventDate: w.eventDate } : {}), createdAt: w.createdAt, expiresAt: w.expiresAt, status: w.status });

function queueEntry(row: DevQueueRow): WishlistQueueEntry {
  const thumbs = row.items
    .map((i) => product(i.productId)?.images[0])
    .filter((img): img is ProductDTO['images'][number] => Boolean(img))
    .slice(0, 3)
    .map((img) => ({ ...img, ...(IMAGE_PLACEHOLDERS[img.url] ? { placeholder: IMAGE_PLACEHOLDERS[img.url] } : {}) }));
  return {
    ...dto(row),
    position: row.position,
    itemCount: row.items.length,
    thumbs,
    sameNumberCount: row.sameNumberCount,
    contested: row.contested.map((c) => ({ productId: c.productId, productName: product(c.productId)?.name ?? 'A piece', earlier: c.earlier })),
  };
}

/** Called by the mock checkout when an order came from a wishlist. */
export function markWishlistOrdered(code: string, orderId: string) {
  void http.post(`${path(code)}/order`, { orderId }).catch(() => {});
}

/** POST /api/kiosk/wishlists, called by the mock kiosk service once it has checked the products. */
export function createMockWishlist(input: WishlistCreateInput, ttlHours: number, idempotencyKey: string): Promise<WishlistCreated> {
  return http.post(BASE, { input, ttlHours }, { idempotencyKey });
}

export const mockWishlists: WishlistsService = {
  async queue() {
    await simulate();
    await currentActor();
    const { items } = await http.get<{ items: DevQueueRow[] }>(BASE);
    return { items: items.map(queueEntry) };
  },

  async get(code) {
    await simulate();
    await currentActor();
    if (!WISHLIST_CODE_PATTERN.test(code.trim().toUpperCase())) throw new ApiError('WISHLIST_NOT_FOUND', 'Wishlist codes are 6 letters and digits, like K7M2QX.', 404);
    const { wishlist: w } = await http.get<{ wishlist: DevWishlist & { wantedEarlierBy: Record<string, DevEarlier> } }>(path(code));
    const items = w.items.flatMap(({ productId, mode, note }) => {
      const p = product(productId);
      const earlier = w.wantedEarlierBy[productId];
      return p ? [{ product: clone(p), mode, ...itemState(p, mode), ...(note ? { note } : {}), ...(earlier ? { wantedEarlierBy: earlier } : {}) }] : [];
    });
    return { wishlist: dto(w), items };
  },

  async claim(code) {
    await simulate();
    const actor = await currentActor();
    return http.post(`${path(code)}/claim`, { by: actor.name });
  },

  async dismiss(code) {
    await simulate();
    const actor = await currentActor();
    await http.post(`${path(code)}/dismiss`, { by: actor.name });
  },
};
