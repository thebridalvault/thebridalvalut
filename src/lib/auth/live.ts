import { ApiError } from '@/services/errors';
import { http } from '@/services/http';
import type { AuthClient, AuthError, AuthErrorCode, AuthResult, Session, TokenInfo } from './types';

/*
 * The AuthClient over the B1 and B2 routes
 * (api-contract §3). Screens are unchanged; only this file knows the endpoints.
 */

const KNOWN: ReadonlySet<string> = new Set<AuthErrorCode>([
  'INVALID_CREDENTIALS',
  'RATE_LIMITED',
  'VALIDATION_FAILED',
  'SETUP_NOT_AVAILABLE',
  'SETUP_TOKEN_INVALID',
  'INVITE_INVALID',
  'INVITE_EXPIRED',
  'INVITE_USED',
  'NETWORK',
  'INTERNAL',
]);

function toAuthError(e: unknown): AuthError {
  if (!(e instanceof ApiError)) return { code: 'INTERNAL', message: 'Something went wrong on our side. Try again in a moment.' };
  const retry = e.details?.retryAfterSec;
  return {
    code: KNOWN.has(e.code) ? (e.code as AuthErrorCode) : 'INTERNAL',
    message: e.message,
    ...(typeof retry === 'number' ? { retryAfterSec: retry } : {}),
  };
}

async function attempt<T>(fn: () => Promise<T>): Promise<AuthResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    return { ok: false, error: toAuthError(e) };
  }
}

/* The last session seen: a network blip keeps it (the offline banner covers that), so it doesn't read as "signed out". */
let last: Session | null = null;

async function signIn(email: string, password: string): Promise<Session> {
  const { session } = await http.post<{ session: Session }>('/api/auth/login', { email, password });
  last = session;
  return session;
}

export const liveAuth: AuthClient = {
  async getSession() {
    try {
      // 204 (no session) arrives as undefined.
      last = (await http.get<Session | undefined>('/api/auth/session')) ?? null;
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'NETWORK')) last = null;
    }
    return last && new Date(last.expires).getTime() > Date.now() ? last : null;
  },

  signIn: (input) => attempt(() => signIn(input.email, input.password)),

  async signOut() {
    last = null;
    await http.post('/api/auth/signout').catch(() => undefined);
  },

  getSetupStatus: () => attempt(() => http.get<{ needsSetup: boolean }>('/api/setup/status')),

  setup: (input) =>
    attempt(async () => {
      await http.post('/api/setup', input);
      return signIn(input.email, input.password);
    }),

  getToken: (token, purpose) => attempt(() => http.get<TokenInfo>(`/api/invites/${encodeURIComponent(token)}`, { purpose })),

  acceptInvite: (token, input) =>
    attempt(async () => {
      const { email } = await http.post<{ email: string }>(`/api/invites/${encodeURIComponent(token)}/accept`, { purpose: 'invite', ...input });
      // The invite set a password; sign in with it.
      return signIn(email, input.password);
    }),

  requestReset: (input) => attempt(() => http.post<{ sent: true }>('/api/password-reset', input)),

  requestAccess: (input) => attempt(() => http.post<{ sent: true }>('/api/access-requests', input)),

  resetPassword: (token, input) => attempt(() => http.post<{ email: string }>(`/api/invites/${encodeURIComponent(token)}/accept`, { purpose: 'reset', ...input })),
};
