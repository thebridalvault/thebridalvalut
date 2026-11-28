/*
 * Kiosk and wishlist constants shared by screens and validators. Zod-free, so the kiosk's first
 * load doesn't carry the validators (D-92, D-215); src/validators/kiosk.ts re-exports them.
 */

export const KIOSK_SORTS = ['newest', 'price_asc', 'price_desc', 'name'] as const;
export type KioskSort = (typeof KIOSK_SORTS)[number];

/** The kiosk date check covers at most this many days (D-166). */
export const KIOSK_DATE_CHECK_MAX_DAYS = 30;

export const WISHLIST_MAX_ITEMS = 30;
export const WISHLIST_NOTE_MAX = 200;
export const WISHLIST_NAME_MAX = 80;

/** Rent or buy, chosen per item by the customer (D-185). */
export const WISH_MODES = ['rent', 'sale'] as const;
export type WishMode = (typeof WISH_MODES)[number];

/** A wishlist code: 6 characters from an alphabet without look-alikes (no I, L, O, 0, 1). */
export const WISHLIST_CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

/** Kiosk pairing (B6, K-01): an 8-digit, single-use code an Admin creates; valid for 10 minutes. */
export const PAIRING_CODE_LENGTH = 8;
export const PAIRING_CODE_PATTERN = /^\d{8}$/;
export const PAIRING_CODE_TTL_MINUTES = 10;
export const DEVICE_NAME_MAX = 60;
