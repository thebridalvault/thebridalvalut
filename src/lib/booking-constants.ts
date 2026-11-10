/*
 * Booking action constants shared by screens and validators. Zod-free, so admin pages can
 * import them without pulling the validators into their bundle (D-92).
 */

/** Brief: good, needs repair, damaged, lost (D-146). */
export const RETURN_CONDITIONS = ['good', 'needs_repair', 'damaged', 'lost'] as const;
export type ReturnCondition = (typeof RETURN_CONDITIONS)[number];

export const RETURN_CONDITION_LABEL: Record<ReturnCondition, string> = {
  good: 'Good',
  needs_repair: 'Needs repair',
  damaged: 'Damaged',
  lost: 'Lost',
};

export const CANCEL_REASONS = ['customer_request', 'no_show', 'store_error', 'other'] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

export const CANCEL_REASON_LABEL: Record<CancelReason, string> = {
  customer_request: 'Customer asked to cancel',
  no_show: 'Customer didn’t come',
  store_error: 'Store mistake',
  other: 'Other',
};

/** Method recorded when a fee is taken out of the deposit instead of paid in money (D-151). */
export const DEPOSIT_OFFSET_METHOD = 'Deposit offset';

/**
 * When a rental balance is due (D-195), in the same words everywhere: checkout, the
 * confirmation, receipts and the pickup dialog. Follows StoreSettings.rental.requireFullPaymentAtPickup.
 */
export const balanceDueWhen = (requireFullPaymentAtPickup: boolean) => (requireFullPaymentAtPickup ? 'at pickup' : 'by return');
