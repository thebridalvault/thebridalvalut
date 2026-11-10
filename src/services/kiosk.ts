import type { KioskAvailabilityQuery, KioskCatalogueQuery, WishlistCreateInput } from '@/validators/kiosk';
import { API_MODE } from './config';
import { http } from './http';
import { lazyService } from './lazy';
import type { KioskAvailability, KioskFacets, KioskProductDTO, KioskSettings, Paged, WishlistCreated } from './types';

/**
 * api-contract.md §3.8, kiosk side (Phase 8). Device scope (`tbv_device` cookie) or an Admin
 * previewing: every call can fail with DEVICE_REVOKED (401). Public fields only.
 */
export interface KioskService {
  /** GET /api/kiosk/settings */
  settings(): Promise<KioskSettings>;
  /** GET /api/kiosk/catalogue (D-165): active, kiosk-visible products. */
  catalogue(query: KioskCatalogueQuery): Promise<Paged<KioskProductDTO>>;
  /** GET /api/kiosk/facets */
  facets(): Promise<KioskFacets>;
  /** GET /api/kiosk/featured: the attract slideshow (D-171), up to 6 products with a photo. */
  featured(): Promise<{ items: KioskProductDTO[] }>;
  /** GET /api/kiosk/products/[id]. NOT_FOUND when removed, inactive or hidden from the kiosk. */
  product(id: string): Promise<{ product: KioskProductDTO }>;
  /** GET /api/kiosk/products/[id]/availability?from&to (D-166). VALIDATION_FAILED for a past or too-long range. */
  availability(id: string, range: KioskAvailabilityQuery): Promise<KioskAvailability>;
  /** POST /api/kiosk/wishlists (D-17, D-167). VALIDATION_FAILED. One Idempotency-Key per tap of "Send". */
  createWishlist(input: WishlistCreateInput, idempotencyKey: string): Promise<WishlistCreated>;
  /** POST /api/kiosk/exit (D-170). INVALID_PIN (403), RATE_LIMITED { retryAfterSec } after 5 wrong tries. Audited. */
  verifyExitPin(pin: string): Promise<{ ok: true }>;
}

const liveKiosk: KioskService = {
  settings: () => http.get('/api/kiosk/settings'),
  catalogue: (query) => http.get('/api/kiosk/catalogue', query),
  facets: () => http.get('/api/kiosk/facets'),
  featured: () => http.get('/api/kiosk/featured'),
  product: (id) => http.get(`/api/kiosk/products/${id}`),
  availability: (id, range) => http.get(`/api/kiosk/products/${id}/availability`, range),
  createWishlist: (input, idempotencyKey) => http.post('/api/kiosk/wishlists', input, { idempotencyKey }),
  verifyExitPin: (pin) => http.post('/api/kiosk/exit', { pin }),
};

export const kiosk: KioskService = API_MODE === 'live' ? liveKiosk : lazyService(() => import('./mock/kiosk').then((m) => m.mockKiosk));
