import 'server-only';
import { Auth, raw, skipCSRFCheck, type AuthConfig } from '@auth/core';
import { CredentialsSignin } from '@auth/core/errors';
import Credentials from '@auth/core/providers/credentials';
import { authConfig, SESSION_COOKIE } from '@/auth.config';
import type { Actor } from '@/server/actor';
import { writeAudit } from '@/server/audit';
import { env, requireEnv } from '@/server/env';
import { revokeSessionBySid } from '@/server/guard';
import { authorizeCredentials, type AuthorizedUser } from '@/server/login';
import { log } from '@/server/log';
import { getClientIp, getUserAgent } from '@/server/request';

/*
 * The server half of Auth.js v5 (docs/backend/security.md §9). POST /api/auth/login and
 * POST /api/auth/signout drive Auth.js core directly, the way next-auth's own server signIn()
 * does, but with an explicit Request instead of next/headers: the routes stay plain apiRoute
 * handlers with the standard error envelope, and tests can run them outside Next.
 *
 * Auth.js's HTTP endpoints (/api/auth/callback/*, /csrf, /providers, /signin) are not exposed
 * (D-258): sign-in has exactly one door, behind apiRoute's origin check.
 */

interface CallScope {
  req: Request;
  requestId?: string;
  onAuthorized?: (user: AuthorizedUser) => void;
}

/** Auth.js logs every failed sign-in as an error; keep only real faults, by name, without data. */
const logger: AuthConfig['logger'] = {
  error(e) {
    if (e instanceof CredentialsSignin) return;
    log('error', 'auth.error', { error: e.name });
  },
  warn(code) {
    log('warn', 'auth.warn', { code });
  },
  debug() {},
};

function config(scope: CallScope): AuthConfig {
  const ip = getClientIp(scope.req);
  const userAgent = getUserAgent(scope.req);
  return {
    ...authConfig,
    secret: requireEnv('AUTH_SECRET'),
    logger,
    providers: [
      Credentials({
        credentials: { email: {}, password: {} },
        async authorize(credentials) {
          const user = await authorizeCredentials(credentials, { ip, userAgent, requestId: scope.requestId });
          if (!user) return null;
          scope.onAuthorized?.(user);
          return { id: user.id, role: user.role, sid: user.sid };
        },
      }),
    ],
    events: {
      async signOut(message) {
        const token = 'token' in message ? message.token : null;
        if (typeof token?.sid !== 'string') return;
        const revoked = await revokeSessionBySid(token.sid, 'signout');
        if (!revoked) return;
        const actor: Actor = { type: 'user', id: String(revoked.userId), role: token.role ?? 'staff', sid: String(revoked._id) };
        await writeAudit(actor, { action: 'session.revoke', entity: 'session', entityId: String(revoked._id), reason: 'signout' }, { ip, userAgent, requestId: scope.requestId });
      },
    },
  };
}

function appOrigin(req: Request): string {
  return env().APP_URL ?? new URL(req.url).origin;
}

/** Set-Cookie values for the session cookie (and its chunks) Auth.js asked for. */
function sessionCookies(cookies: readonly { name: string; value: string; options?: object }[] | undefined): string[] {
  return (cookies ?? []).filter((c) => c.name === SESSION_COOKIE || c.name.startsWith(`${SESSION_COOKIE}.`)).map((c) => serializeCookie(c.name, c.value, (c.options ?? {}) as Record<string, unknown>));
}

function serializeCookie(name: string, value: string, o: Record<string, unknown>): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${typeof o.path === 'string' ? o.path : '/'}`];
  if (o.expires instanceof Date) parts.push(`Expires=${o.expires.toUTCString()}`);
  if (typeof o.maxAge === 'number') parts.push(`Max-Age=${Math.floor(o.maxAge)}`);
  if (o.httpOnly) parts.push('HttpOnly');
  if (o.secure) parts.push('Secure');
  if (typeof o.sameSite === 'string') parts.push(`SameSite=${o.sameSite[0]!.toUpperCase()}${o.sameSite.slice(1)}`);
  return parts.join('; ');
}

function forwardedHeaders(req: Request, extra: Record<string, string>): Headers {
  const h = new Headers(extra);
  for (const k of ['user-agent', 'x-forwarded-for', 'x-real-ip', 'cookie']) {
    const v = req.headers.get(k);
    if (v) h.set(k, v);
  }
  return h;
}

/**
 * Runs the Credentials sign-in. Resolves with the user and the Set-Cookie values on success;
 * rejects with CredentialsSignin (code 'credentials' or 'too_many_attempts') otherwise.
 */
export async function signInWithPassword(req: Request, input: { email: string; password: string }, requestId?: string): Promise<{ user: AuthorizedUser; setCookies: string[] }> {
  let user: AuthorizedUser | null = null;
  const origin = appOrigin(req);
  const authReq = new Request(`${origin}/api/auth/callback/credentials`, {
    method: 'POST',
    headers: forwardedHeaders(req, { 'content-type': 'application/x-www-form-urlencoded' }),
    body: new URLSearchParams({ email: input.email, password: input.password, callbackUrl: `${origin}/` }),
  });
  const res = await Auth(authReq, {
    ...config({ req, requestId, onAuthorized: (u) => (user = u) }),
    raw,
    skipCSRFCheck,
  });
  if (res instanceof Response || !user) throw new Error('Auth.js sign-in did not complete.');
  return { user, setCookies: sessionCookies(res.cookies) };
}

/** Runs Auth.js sign-out: events.signOut revokes the AuthSession; returns the cookie-clearing Set-Cookie values. */
export async function signOutSession(req: Request, requestId?: string): Promise<string[]> {
  const origin = appOrigin(req);
  const authReq = new Request(`${origin}/api/auth/signout`, {
    method: 'POST',
    headers: forwardedHeaders(req, { 'content-type': 'application/x-www-form-urlencoded' }),
    body: new URLSearchParams({ callbackUrl: `${origin}/` }),
  });
  const res = await Auth(authReq, { ...config({ req, requestId }), raw, skipCSRFCheck });
  return res instanceof Response ? [] : sessionCookies(res.cookies);
}
