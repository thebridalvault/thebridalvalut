import { z } from 'zod';
import { KIOSK_DATE_CHECK_MAX_DAYS, KIOSK_SORTS, WISHLIST_CODE_PATTERN, WISHLIST_MAX_ITEMS, WISHLIST_NAME_MAX, WISHLIST_NOTE_MAX, WISH_MODES } from '@/lib/kiosk-constants';
import { DateOnly, Money, ObjectId, Page } from './common';
import { phoneSchema } from './customer';
import { KIOSK_PIN_PATTERN } from './settings';

/*
 * Kiosk requests (api-contract.md §3.8, extended in Phase 8: D-165 to D-170). The kiosk is a
 * paired device, not a user: it reads public product fields and creates wishlists, nothing else.
 */

// Constants live in src/lib/kiosk-constants.ts (zod-free); re-exported for server code.
export { KIOSK_DATE_CHECK_MAX_DAYS, KIOSK_SORTS, WISHLIST_CODE_PATTERN, WISHLIST_MAX_ITEMS, WISHLIST_NAME_MAX, WISHLIST_NOTE_MAX, WISH_MODES };
export type { KioskSort, WishMode } from '@/lib/kiosk-constants';

/** Comma-separated list in a query string, e.g. `colour=Ivory,Red`. */
const csv = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []));

/** GET /api/kiosk/catalogue (D-165). priceMin <= price < priceMax, on the price for `mode` (either price without one). */
export const kioskCatalogueQuerySchema = Page.extend({
  q: z.string().trim().max(80).optional(),
  category: ObjectId.optional(),
  mode: z.enum(['rent', 'sale']).optional(),
  colour: csv,
  size: csv,
  tag: csv,
  priceMin: z.coerce.number().pipe(Money).optional(),
  priceMax: z.coerce.number().pipe(Money).optional(),
  sort: z.enum(KIOSK_SORTS).default('newest'),
});

/** GET /api/kiosk/products/[id]/availability (D-166). Same window rule as checkout; the answer is only free or not. */
export const kioskAvailabilityQuerySchema = z
  .object({ from: DateOnly, to: DateOnly })
  .refine((q) => q.from <= q.to, { message: 'The last day must be on or after the first.', path: ['to'] });




/** The name and mobile the kiosk asks for (D-184). Shared by the drawer and the handler. */
export const wishlistContactSchema = z.object({
  customerName: z.string().trim().min(1, 'Enter your name.').max(WISHLIST_NAME_MAX, `Use ${WISHLIST_NAME_MAX} characters or fewer.`),
  phone: phoneSchema,
});

/**
 * POST /api/kiosk/wishlists (D-17, D-184, D-185). Name and mobile are required so staff can find
 * the list in the POS queue; each item says whether the customer wants to rent or buy it.
 */
export const wishlistCreateSchema = wishlistContactSchema.extend({
  items: z
    .array(
      z.object({
        productId: ObjectId,
        mode: z.enum(WISH_MODES),
        note: z.string().trim().max(WISHLIST_NOTE_MAX, `Keep notes to ${WISHLIST_NOTE_MAX} characters.`).optional(),
      })
    )
    .min(1, 'Add at least one item.')
    .max(WISHLIST_MAX_ITEMS, `A wishlist holds up to ${WISHLIST_MAX_ITEMS} items.`)
    .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, 'Each item only once.'),
  eventDate: DateOnly.optional(),
});

/** POST /api/kiosk/exit (D-170). */
export const kioskExitSchema = z.object({ pin: z.string().regex(KIOSK_PIN_PATTERN, 'Enter the 4 to 8 digit PIN.') });

export type KioskCatalogueQuery = z.input<typeof kioskCatalogueQuerySchema>;
export type KioskAvailabilityQuery = z.infer<typeof kioskAvailabilityQuerySchema>;
export type WishlistCreateInput = z.infer<typeof wishlistCreateSchema>;
