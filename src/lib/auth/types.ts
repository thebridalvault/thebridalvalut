/*
 * The auth client contract (Auth.js behind the B1/B2 routes, src/lib/auth/live.ts).
 * Screens import `auth` from '@/lib/auth' and never call the endpoints themselves.
 */
import type { AcceptInviteInput, AccessRequestInput, ForgotPasswordInput, LoginInput, ResetPasswordInput, SetupInput } from '@/validators/auth';

export type Role = 'admin' | 'staff';

/** Why a session must set a new password first: a first sign-in (D-343) or a breached password (D-361). */
export type PasswordChangeReason = 'first' | 'breached';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** First sign-in, or a password found in a breach: must change the password before using anything else (D-343, D-361). */
  mustChangePassword?: boolean;
  passwordChangeReason?: PasswordChangeReason;
}

/** Same shape as a NextAuth session: `expires` is an ISO timestamp. */
export interface Session {
  user: SessionUser;
  expires: string;
}

/* Codes mirror api-contract.md §2 (INVALID_CREDENTIALS = NextAuth's CredentialsSignin). */
export type AuthErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'RATE_LIMITED'
  | 'VALIDATION_FAILED'
  | 'SETUP_NOT_AVAILABLE'
  | 'SETUP_TOKEN_INVALID'
  | 'INVITE_INVALID'
  | 'INVITE_EXPIRED'
  | 'INVITE_USED'
  | 'NETWORK'
  | 'INTERNAL';

export interface AuthError {
  code: AuthErrorCode;
  message: string;
  /** RATE_LIMITED only. */
  retryAfterSec?: number;
}

export type AuthResult<T> = { ok: true; data: T } | { ok: false; error: AuthError };

export type TokenPurpose = 'invite' | 'reset';

/** GET /api/invites/[token] */
export interface TokenInfo {
  /** Masked by the live server (pr•••@example.com, D-271). */
  email: string;
  name: string;
  purpose: TokenPurpose;
  expiresAt: string;
}

export interface AuthClient {
  getSession(): Promise<Session | null>;
  /** Generic failure for unknown email, wrong password and deactivated user alike. */
  signIn(input: LoginInput): Promise<AuthResult<Session>>;
  signOut(): Promise<void>;
  getSetupStatus(): Promise<AuthResult<{ needsSetup: boolean }>>;
  /** Creates the first admin and the store name, then signs in. */
  setup(input: SetupInput): Promise<AuthResult<Session>>;
  /** Validates an invite or reset link before showing its form. */
  getToken(token: string, purpose: TokenPurpose): Promise<AuthResult<TokenInfo>>;
  /** Sets name and password from an invite, then signs in. */
  acceptInvite(token: string, input: AcceptInviteInput): Promise<AuthResult<Session>>;
  /** Always succeeds for a well-formed email (never reveals whether it exists), unless rate limited. */
  requestReset(input: ForgotPasswordInput): Promise<AuthResult<{ sent: true }>>;
  /** Asks the store's admins for an invite (D-344). Same answer whether or not the email has an account. */
  requestAccess(input: AccessRequestInput): Promise<AuthResult<{ sent: true }>>;
  /** Sets a new password from a reset link. Does not sign in. */
  resetPassword(token: string, input: ResetPasswordInput): Promise<AuthResult<{ email: string }>>;
}
