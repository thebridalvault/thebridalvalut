import { API_MODE } from './config';
import { http } from './http';
import { lazyService } from './lazy';
import type { WishlistDTO, WishlistItem, WishlistQueueEntry } from './types';

/** api-contract.md §3.8, staff side. */
export interface WishlistsService {
  /** GET /api/wishlists?status=open (D-186): the POS queue, in send order (D-188). */
  queue(): Promise<{ items: WishlistQueueEntry[] }>;
  /** GET /api/wishlists/[code]. WISHLIST_NOT_FOUND, WISHLIST_EXPIRED, RATE_LIMITED */
  get(code: string): Promise<{ wishlist: WishlistDTO; items: WishlistItem[] }>;
  /** POST /api/wishlists/[code]/claim. WISHLIST_CLAIMED { claimedBy, claimedAt, orderId? }, WISHLIST_EXPIRED, INVALID_TRANSITION (dismissed) */
  claim(code: string): Promise<{ wishlistId: string }>;
  /** POST /api/wishlists/[code]/dismiss (D-186): off the queue (customer left). Audited. INVALID_TRANSITION unless open. */
  dismiss(code: string): Promise<void>;
}

const liveWishlists: WishlistsService = {
  queue: () => http.get('/api/wishlists', { status: 'open' }),
  get: (code) => http.get(`/api/wishlists/${encodeURIComponent(code)}`),
  claim: (code) => http.post(`/api/wishlists/${encodeURIComponent(code)}/claim`),
  dismiss: (code) => http.post(`/api/wishlists/${encodeURIComponent(code)}/dismiss`),
};

export const wishlists: WishlistsService = API_MODE === 'live' ? liveWishlists : lazyService(() => import('./mock/wishlists').then((m) => m.mockWishlists));
