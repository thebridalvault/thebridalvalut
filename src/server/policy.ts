import 'server-only';
import type { PasswordChangeReason } from '@/lib/auth/types';
import type { UserRole } from '@/validators/user';
import type { RateRule } from './rate-limit';

/*
 * Session and sign-in policy (docs/backend/security.md §7). One place for the numbers, so
 * the guard, the login and the tests can't disagree.
 */

/** Absolute session length from sign-in (contract D-66/D-230: 8 h, shorter than the prompt's 12 h; D-255). Lives in the edge-safe config. */
export { SESSION_MAX_AGE_SEC } from '@/auth.config';

/** Signed out after this long without a request (status polls don't count). 30 minutes for everyone: ASVS L2 3.3.2 (B8, D-360; Staff had 60, D-255). */
export const IDLE_TIMEOUT_MS: Record<UserRole, number> = { admin: 30 * 60_000, staff: 30 * 60_000 };

/** lastSeenAt is written at most this often. */
export const LAST_SEEN_THROTTLE_MS = 60_000;

/** Sign-in attempts per hashed email and per client IP. */
export const LOGIN_EMAIL_LIMIT: RateRule = { name: 'login:email', limit: 5, windowSec: 15 * 60 };
export const LOGIN_IP_LIMIT: RateRule = { name: 'login:ip', limit: 30, windowSec: 15 * 60 };

/** Consecutive wrong passwords that lock the account, and for how long. */
export const LOCKOUT_THRESHOLD = 10;
export const LOCKOUT_MS = 30 * 60_000;

/** B2 (security.md §17–§20). Reset links last 30 minutes (the prompt; the contract said 1 h, D-272). */
export const RESET_TOKEN_TTL_MS = 30 * 60_000;
/** Forgot-password requests per hashed email (the route also limits per IP). */
export const RESET_EMAIL_LIMIT: RateRule = { name: 'password-reset:email', limit: 3, windowSec: 15 * 60 };
/** D-344: one access request per email a day; the route also caps each IP at 5 an hour. */
export const ACCESS_REQUEST_EMAIL_LIMIT: RateRule = { name: 'access-request:email', limit: 1, windowSec: 24 * 60 * 60 };

/** Must this account set a new password before anything else, and why (D-343, D-361)? */
export function passwordChangeReasonOf(user: { passwordChangedAt?: Date | null; passwordBreachedAt?: Date | null }): PasswordChangeReason | undefined {
  if (!user.passwordChangedAt) return 'first';
  return user.passwordBreachedAt ? 'breached' : undefined;
}
