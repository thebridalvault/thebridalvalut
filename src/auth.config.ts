import type { AuthConfig } from '@auth/core';

/*
 * The edge-safe half of the Auth.js v5 config (no database, no 'server-only'): shared by
 * src/auth.ts (sign-in, sign-out) and src/proxy.ts (reads the cookie for page routing).
 * docs/backend/security.md §9.
 *
 * The session is a JWT encrypted with AUTH_SECRET, holding only the user id, role and the
 * random session id. The role here is a routing hint; every API call and protected page
 * re-reads the user and the AuthSession from the database (src/server/guard.ts).
 */

/** Absolute session length (D-255; src/server/policy.ts re-exports it). */
export const SESSION_MAX_AGE_SEC = 8 * 60 * 60;

/** Secure cookies whenever the app is served over https (always in production: env.ts). */
export const SECURE_COOKIES = (process.env.APP_URL ?? '').startsWith('https://');

/** `__Host-` binds the cookie to this exact origin: Secure, Path=/, no Domain. */
export const SESSION_COOKIE = SECURE_COOKIES ? '__Host-tbv.session' : 'tbv.session';

export const authConfig = {
  basePath: '/api/auth',
  // Auth.js never sees a browser's Host header: src/auth.ts builds every request it hands to Auth()
  // from APP_URL (appOrigin), so trusting that host is safe on any platform, and AUTH_TRUST_HOST /
  // AUTH_URL aren't used (D-374, docs/backend/deployment.md §2).
  trustHost: true,
  session: { strategy: 'jwt', maxAge: SESSION_MAX_AGE_SEC },
  jwt: { maxAge: SESSION_MAX_AGE_SEC },
  pages: { signIn: '/login' },
  useSecureCookies: SECURE_COOKIES,
  cookies: {
    sessionToken: { name: SESSION_COOKIE, options: { httpOnly: true, sameSite: 'lax', path: '/', secure: SECURE_COOKIES } },
  },
  providers: [],
  callbacks: {
    /** At sign-in, keep only uid, role and sid: no name, email or picture in the cookie. */
    jwt({ token, user }) {
      if (user) return { sub: user.id, role: user.role, sid: user.sid };
      return token;
    },
    /** Never exposes sid. (The app's own GET /api/auth/session answers from the database instead.) */
    session({ session, token }) {
      return { expires: session.expires, user: { id: token.sub ?? '', role: token.role } } as typeof session;
    },
  },
} satisfies Omit<AuthConfig, 'secret'>;
