import { getToken } from '@auth/core/jwt';
import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from '@/auth.config';
import { ROLE_HOME, roleCanAccess } from '@/lib/auth/redirect';
import type { Role } from '@/lib/auth/types';

/*
 * Page routing and the Content-Security-Policy (Next 16 renamed middleware.ts to proxy.ts; D-62).
 * Rules follow screen-inventory.md §0.
 *
 * THIS IS NOT THE SECURITY BOUNDARY. It reads the session cookie only to send people to the
 * right screen: it never touches the database, so it can't see a revoked session, a disabled
 * user or a role change. Every protected page calls requirePageAuth() and every API route goes
 * through apiRoute(); those re-check the session against the database (docs/backend/security.md §12).
 */

const DEVICE_COOKIE = 'tbv_device';
const SIGNED_OUT_ONLY = ['/login', '/signup', '/accept-invite'];
/** Read by requirePageAuth() to send people back after signing in. */
const PATH_HEADER = 'x-tbv-path';

interface SessionState {
  role: Role | null;
  expired: boolean;
}

async function readSession(req: NextRequest): Promise<SessionState> {
  const raw = req.cookies.get(SESSION_COOKIE)?.value;
  const secret = process.env.AUTH_SECRET;
  if (!raw || !secret) return { role: null, expired: false };
  // Decrypts and checks `exp`; a cookie that fails reads as expired (the session-expired banner).
  const token = await getToken({ req: { headers: new Headers({ cookie: `${SESSION_COOKIE}=${raw}` }) }, secret, cookieName: SESSION_COOKIE, salt: SESSION_COOKIE });
  const role = token?.role === 'admin' || token?.role === 'staff' ? token.role : null;
  return { role, expired: !role };
}

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/**
 * Nonce-based CSP (security.md §12). Next adds the nonce to its own scripts when it finds this
 * header on the request; the root layout renders dynamically so every page gets a fresh one.
 */
function contentSecurityPolicy(nonce: string): string {
  const dev = process.env.NODE_ENV !== 'production';
  // Cloudinary (D-378): uploads POST to its API, product images load from its CDN. None with the local dev store.
  const cloudinary = Boolean(process.env.CLOUDINARY_CLOUD_NAME);
  return [
    `default-src 'self'`,
    // B3: the browser POSTs files straight to Cloudinary (api-contract §1.4).
    `connect-src 'self'${cloudinary ? ' https://api.cloudinary.com' : ''}`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:${cloudinary ? ' https://res.cloudinary.com' : ''}`,
    `font-src 'self'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    // Not in development: a LAN tablet reaches the dev server over plain http (D-189).
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

function toLogin(req: NextRequest, expired: boolean) {
  const url = new URL('/login', req.url);
  url.searchParams.set('next', req.nextUrl.pathname + req.nextUrl.search);
  if (expired) url.searchParams.set('reason', 'session-expired');
  return NextResponse.redirect(url);
}

/** D-214: MAINTENANCE_MODE=1 shows the maintenance page on every screen (503, so crawlers and monitors know). */
function maintenance(req: NextRequest, headers: Headers) {
  if (process.env.MAINTENANCE_MODE !== '1' || req.nextUrl.pathname === '/maintenance') return null;
  return NextResponse.rewrite(new URL('/maintenance', req.url), { status: 503, headers: { 'Retry-After': '300' }, request: { headers } });
}

function route(req: NextRequest, session: SessionState, headers: Headers): NextResponse {
  const path = req.nextUrl.pathname;
  const next = () => NextResponse.next({ request: { headers } });

  // Kiosk: paired device or an Admin previewing. Pairing itself is public.
  if (under(path, '/kiosk') && !under(path, '/kiosk/pair')) {
    if (req.cookies.has(DEVICE_COOKIE) || session.role === 'admin') return next();
    return NextResponse.redirect(new URL('/kiosk/pair', req.url));
  }

  if (under(path, '/admin') || under(path, '/pos') || under(path, '/account')) {
    if (!session.role) return toLogin(req, session.expired);
    if (!roleCanAccess(session.role, path)) {
      const url = new URL('/unauthorized', req.url);
      url.searchParams.set('from', path);
      return NextResponse.redirect(url);
    }
    return next();
  }

  // The server ended this session (revoked, idle, deactivated) though the cookie still decrypts:
  // stay on /login, or requirePageAuth and this rule would bounce each other forever.
  const endedByServer = req.nextUrl.searchParams.get('reason') === 'session-expired';
  if (session.role && !endedByServer && SIGNED_OUT_ONLY.some((p) => under(path, p))) {
    return NextResponse.redirect(new URL(ROLE_HOME[session.role], req.url));
  }

  return next();
}

export async function proxy(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy(nonce);
  const headers = new Headers(req.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', csp);
  headers.set(PATH_HEADER, req.nextUrl.pathname + req.nextUrl.search);

  const res = maintenance(req, headers) ?? route(req, await readSession(req), headers);
  res.headers.set('content-security-policy', csp);
  return res;
}

export const config = {
  // Every page (maintenance mode covers them all); API routes, assets and the system pages are skipped.
  matcher: ['/((?!api/|_next/|offline|maintenance|dev/|.*\\.[a-z0-9]+$).*)'],
};
