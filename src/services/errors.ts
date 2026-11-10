/*
 * The error envelope from api-contract.md §1-2, as a thrown value. Services reject with
 * ApiError so async UI (ConfirmDialog, forms) can catch one type. NETWORK is client-side:
 * the request never got a response.
 * ABORTED is client-side too: the caller cancelled it (an upload).
 */
export type ApiErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'DUPLICATE_EMAIL'
  | 'LAST_ADMIN'
  | 'SELF_CHANGE_NOT_ALLOWED'
  | 'STALE_VERSION'
  | 'CATEGORY_IN_USE'
  | 'DUPLICATE_CATEGORY'
  | 'INVOICE_NUMBER_TOO_LOW'
  | 'CURRENCY_LOCKED'
  | 'DUPLICATE_SKU'
  | 'DUPLICATE_BARCODE'
  | 'UNKNOWN_BARCODE'
  | 'PRODUCTS_HAVE_BOOKINGS'
  | 'BOOKING_CONFLICT'
  | 'STOCK_INSUFFICIENT'
  | 'PRODUCT_UNAVAILABLE'
  | 'PRODUCT_NOT_SELLABLE'
  | 'PRODUCT_NOT_RENTABLE'
  | 'BACKDATE_NOT_ALLOWED'
  | 'PAYMENT_METHOD_INVALID'
  | 'PAYMENT_EXCEEDS_BALANCE'
  | 'DUPLICATE_PHONE'
  | 'WISHLIST_NOT_FOUND'
  | 'WISHLIST_EXPIRED'
  | 'WISHLIST_CLAIMED'
  | 'INVALID_TRANSITION'
  | 'PICKUP_BALANCE_DUE'
  | 'PICKUP_TOO_EARLY'
  | 'REFUND_EXCEEDS_PAID'
  | 'DEPOSIT_REFUND_EXCEEDS_HELD'
  | 'RATE_LIMITED'
  | 'DEVICE_REVOKED'
  | 'INVALID_PIN'
  | 'INTERNAL'
  | 'NETWORK'
  | 'ABORTED'
  | (string & {});

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: ApiErrorCode, message: string, status = 0, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function isApiError(e: unknown, code?: ApiErrorCode): e is ApiError {
  return e instanceof ApiError && (code === undefined || e.code === code);
}

/** A sentence for the UI from any rejection. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return 'Something went wrong. Try again in a moment.';
}
