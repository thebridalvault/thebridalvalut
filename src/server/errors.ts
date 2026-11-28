import 'server-only';
import type { ApiErrorCode } from '@/services/errors';

/*
 * The error envelope (docs/backend/api-contract.md §2) as a thrown value. Handlers throw
 * ApiFailure; apiRoute() turns it into `{ error: { code, message, details } }` with the status
 * below. `message` is shown to people as is, so it's a plain sentence.
 */

export const ERROR_STATUS: Partial<Record<ApiErrorCode, number>> = {
  VALIDATION_FAILED: 400,
  UPLOAD_INVALID: 400,
  PRODUCT_NOT_SELLABLE: 400,
  PRODUCT_NOT_RENTABLE: 400,
  PAYMENT_METHOD_INVALID: 400,
  PAYMENT_EXCEEDS_BALANCE: 400,
  REFUND_EXCEEDS_PAID: 400,
  DEPOSIT_REFUND_EXCEEDS_HELD: 400,
  PAIRING_CODE_INVALID: 400,
  INVALID_CREDENTIALS: 401,
  UNAUTHENTICATED: 401,
  STEP_UP_REQUIRED: 401,
  DEVICE_REVOKED: 401,
  FORBIDDEN: 403,
  PASSWORD_CHANGE_REQUIRED: 403,
  BACKDATE_NOT_ALLOWED: 403,
  INVALID_PIN: 403,
  SETUP_TOKEN_INVALID: 403,
  NOT_FOUND: 404,
  UNKNOWN_BARCODE: 404,
  SETUP_NOT_AVAILABLE: 404,
  WISHLIST_NOT_FOUND: 404,
  BOOKING_CONFLICT: 409,
  STOCK_INSUFFICIENT: 409,
  PRODUCT_UNAVAILABLE: 409,
  STOCK_BELOW_BOOKED: 409,
  PRODUCTS_HAVE_BOOKINGS: 409,
  PRODUCT_IN_USE: 409,
  INVALID_TRANSITION: 409,
  PICKUP_BALANCE_DUE: 409,
  PICKUP_TOO_EARLY: 409,
  DUPLICATE_SKU: 409,
  DUPLICATE_BARCODE: 409,
  DUPLICATE_EMAIL: 409,
  DUPLICATE_PHONE: 409,
  DUPLICATE_CATEGORY: 409,
  CATEGORY_IN_USE: 409,
  LAST_ADMIN: 409,
  SELF_CHANGE_NOT_ALLOWED: 409,
  CURRENCY_LOCKED: 409,
  INVOICE_NUMBER_TOO_LOW: 409,
  STALE_VERSION: 409,
  WISHLIST_CLAIMED: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  REQUEST_IN_PROGRESS: 409,
  CONFLICT: 409,
  INVITE_INVALID: 410,
  INVITE_USED: 410,
  INVITE_EXPIRED: 410,
  WISHLIST_EXPIRED: 410,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  SERVICE_UNAVAILABLE: 503,
};

export class ApiFailure extends Error {
  readonly status: number;

  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
    status?: number
  ) {
    super(message);
    this.name = 'ApiFailure';
    this.status = status ?? ERROR_STATUS[code] ?? 500;
  }
}

export const isApiFailure = (e: unknown): e is ApiFailure => e instanceof ApiFailure;

/* The ones apiRoute and most handlers throw, with the wording the screens show. */
export const failures = {
  unauthenticated: () => new ApiFailure('UNAUTHENTICATED', 'Your session has ended. Sign in again.'),
  deviceRevoked: () => new ApiFailure('DEVICE_REVOKED', 'This kiosk isn’t paired any more. Ask staff to pair it again.'),
  forbidden: (required: string[]) => new ApiFailure('FORBIDDEN', 'You don’t have access to this.', { required }),
  badOrigin: () => new ApiFailure('FORBIDDEN', 'This request didn’t come from the app.', { reason: 'origin' }),
  passwordChangeRequired: () => new ApiFailure('PASSWORD_CHANGE_REQUIRED', 'Set a new password to continue.'),
  stepUpRequired: (methods: string[]) => new ApiFailure('STEP_UP_REQUIRED', 'Confirm it’s you to continue.', { methods }),
  notFound: (what = 'That') => new ApiFailure('NOT_FOUND', `${what} couldn’t be found.`),
  rateLimited: (retryAfterSec: number) => new ApiFailure('RATE_LIMITED', `Too many attempts. Try again in ${retryAfterSec} seconds.`, { retryAfterSec }),
  tooLarge: (maxBytes: number) => new ApiFailure('PAYLOAD_TOO_LARGE', 'That request is too large.', { maxBytes }),
  unavailable: (retryAfterSec = 30) => new ApiFailure('SERVICE_UNAVAILABLE', 'The service is briefly unavailable. Try again in a moment.', { retryAfterSec }),
};
