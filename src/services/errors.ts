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
  /* Backend contract additions (docs/backend/api-contract.md §2). */
  | 'STOCK_BELOW_BOOKED'
  | 'SETUP_TOKEN_INVALID'
  | 'SETUP_NOT_AVAILABLE'
  | 'INVITE_INVALID'
  | 'INVITE_USED'
  | 'INVITE_EXPIRED'
  | 'PAIRING_CODE_INVALID'
  | 'INVALID_CREDENTIALS'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'STEP_UP_REQUIRED'
  | 'UPLOAD_INVALID'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'REQUEST_IN_PROGRESS'
  | 'PAYLOAD_TOO_LARGE'
  /* B3: a hard delete of a product that orders, bookings or wishlists still name. */
  | 'PRODUCT_IN_USE'
  /* B1: a unique index a handler didn't map to a specific DUPLICATE_* code. */
  | 'CONFLICT'
  | 'SERVICE_UNAVAILABLE'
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

  /** 409: the record changed, was taken or moved on; reload and try again. */
  get isConflict(): boolean {
    return this.status === 409;
  }

  /** 429: seconds to wait, from `details.retryAfterSec` or the Retry-After header (http.ts). */
  get retryAfterSec(): number | undefined {
    const sec = this.details?.retryAfterSec;
    return typeof sec === 'number' ? sec : undefined;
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

/**
 * Field messages from 400 VALIDATION_FAILED (the contract's status, D-262) or a 422, keyed by the
 * dotted path of each zod issue (`lines.0.qty`). Empty for any other error.
 */
export function fieldErrors(e: unknown): Record<string, string> {
  if (!(e instanceof ApiError) || !(e.code === 'VALIDATION_FAILED' || e.status === 422)) return {};
  const issues = Array.isArray(e.details?.issues) ? (e.details.issues as { path?: unknown[]; message?: unknown }[]) : [];
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const path = Array.isArray(issue.path) ? issue.path.join('.') : '';
    if (path && typeof issue.message === 'string' && !(path in out)) out[path] = issue.message;
  }
  return out;
}

/**
 * Puts the server's field messages on a react-hook-form form (`setError` from useForm) for the
 * fields it knows. Returns true when at least one was placed, so the caller can skip a banner.
 */
export function applyFieldErrors(e: unknown, setError: (name: never, error: { type: string; message: string }) => void, fields: readonly string[]): boolean {
  let placed = false;
  for (const [path, message] of Object.entries(fieldErrors(e))) {
    if (!fields.includes(path)) continue;
    (setError as (name: string, error: { type: string; message: string }) => void)(path, { type: 'server', message });
    placed = true;
  }
  return placed;
}

export interface ErrorSummary {
  title: string;
  message: string;
  /** 409: the screen should offer Reload. */
  reload: boolean;
  /** 429: seconds before trying again. */
  retryAfterSec?: number;
}

/** One way to word any failure for a toast or banner (useApiError in src/hooks). */
export function describeError(e: unknown): ErrorSummary {
  if (!(e instanceof ApiError)) return { title: 'Something went wrong', message: errorMessage(e), reload: false };
  if (e.status === 429) {
    const sec = e.retryAfterSec;
    return { title: 'Too many attempts', message: sec ? `Try again in ${sec < 60 ? `${sec} s` : `${Math.ceil(sec / 60)} min`}.` : e.message, reload: false, retryAfterSec: sec };
  }
  if (e.isConflict) return { title: 'This changed in the meantime', message: e.message, reload: true };
  if (e.code === 'FORBIDDEN') return { title: 'Not allowed', message: 'You don’t have permission to do that. Ask an admin.', reload: false };
  if (e.code === 'NETWORK') return { title: 'No connection', message: e.message, reload: false };
  if (e.code === 'VALIDATION_FAILED' || e.status === 422) return { title: 'Check the highlighted fields', message: e.message, reload: false };
  return { title: 'That didn’t work', message: e.message, reload: false };
}
