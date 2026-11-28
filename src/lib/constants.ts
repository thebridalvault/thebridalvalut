import type { OrderKind, OrderStatus, PaymentKind } from '@/services/types';
/*
 * Booking statuses as UI constants. `reserved`, `picked_up`, `returned` come from the
 * Project Context; `completed` and `cancelled` from booking-state-machine.md; `draft`
 * from colour-system.md (D-36). Labels follow colour-system.md ("In cleaning" = returned).
 * Shared by the UI, the route handlers and the models (src/models/Booking.ts); the server never stores `draft`.
 */
export const BOOKING_STATUSES = ['draft', 'reserved', 'picked_up', 'returned', 'completed', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BLOCKING_STATUSES: readonly BookingStatus[] = ['reserved', 'picked_up', 'returned'];

export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  draft: 'Draft',
  reserved: 'Reserved',
  picked_up: 'Picked up',
  returned: 'In cleaning',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

/* ---------- server enums (docs/backend/data-model.md), checked against the DTO types ---------- */

/** Statuses the server stores: never `draft` (no cart holds, D-20). */
export const STORED_BOOKING_STATUSES = ['reserved', 'picked_up', 'returned', 'completed', 'cancelled'] as const satisfies readonly BookingStatus[];
export const ORDER_KINDS = ['sale', 'rental'] as const satisfies readonly OrderKind[];
export const ORDER_STATUSES = ['open', 'paid', 'partially_paid', 'void'] as const satisfies readonly OrderStatus[];
export const ALL_PAYMENT_KINDS = ['sale', 'rental', 'deposit', 'deposit_refund', 'refund', 'late_fee', 'damage_charge', 'extension_fee'] as const satisfies readonly PaymentKind[];
export const PAYMENT_DIRECTIONS = ['in', 'out'] as const;
export const WISHLIST_STATUSES = ['open', 'claimed', 'dismissed', 'expired'] as const;

/* ---------- B0 core constants (backend phase B0 prompt) ---------- */

/** Line types in a cart, an order or a booking. */
export const ITEM_TYPES = ['rental', 'sale'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

/**
 * Starter categories for a new store. The store's real categories are the Category collection,
 * editable in Settings (D-80): products reference a category id, not one of these strings (D-251).
 */
export const PRODUCT_CATEGORIES = ['bridal_dress', 'evening_gown', 'veil', 'jewellery', 'headpiece', 'accessory', 'other'] as const;
export type ProductCategoryKey = (typeof PRODUCT_CATEGORIES)[number];

/**
 * Where a booking's money stands, derived from the payments ledger (never stored on its own):
 * unpaid → nothing in; partial → some of the rent in; paid → rent covered; refunded → money went back
 * after cancellation. Orders show the same thing as OrderStatus (open, partially_paid, paid, void).
 */
export const PAYMENT_STATUSES = ['unpaid', 'partial', 'paid', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Cleaning days after a rental when neither the product nor the store sets one (OQ-10: a 5-day rental blocks 7). */
export const DEFAULT_BUFFER_DAYS = 2;
