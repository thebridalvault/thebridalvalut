import { NextResponse, type NextRequest } from 'next/server';
import { MOCK_SESSION_COOKIE, decodeSession, isExpired } from '@/lib/auth/mock-cookie';
import { ROLE_HOME, roleCanAccess } from '@/lib/auth/redirect';
import type { Session } from '@/lib/auth/types';

/*
 * Route guard (Next 16 renamed middleware.ts to proxy.ts; D-62). Rules follow
 * screen-inventory.md §0. This is a UX guard only: every route handler checks auth
 * itself (api-contract §1), because proxy is not a security boundary.
 */

const DEVICE_COOKIE = 'tbv_device';
const SIGNED_OUT_ONLY = ['/login', '/signup', '/accept-invite'];

interface SessionState {
  session: Session | null;
  expired: boolean;
}

function readSession(req: NextRequest): SessionState {
  if (process.env.NEXT_PUBLIC_API_MODE === 'live') {
    // TODO(NextAuth): `const token = await getToken({ req })` and map { id, name, email, role, exp }.
    return { session: null, expired: false };
  }
  const s = decodeSession(req.cookies.get(MOCK_SESSION_COOKIE)?.value);
  if (!s) return { session: null, expired: false };
  return isExpired(s) ? { session: null, expired: true } : { session: s, expired: false };
}

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

function toLogin(req: NextRequest, expired: boolean) {
  const url = new URL('/login', req.url);
  url.searchParams.set('next', req.nextUrl.pathname + req.nextUrl.search);
  if (expired) url.searchParams.set('reason', 'session-expired');
  return NextResponse.redirect(url);
}

export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const { session, expired } = readSession(req);

  // Kiosk: paired device or an Admin previewing. Pairing itself is public.
  if (under(path, '/kiosk') && !under(path, '/kiosk/pair')) {
    if (req.cookies.has(DEVICE_COOKIE) || session?.user.role === 'admin') return NextResponse.next();
    return NextResponse.redirect(new URL('/kiosk/pair', req.url));
  }

  if (under(path, '/admin') || under(path, '/pos')) {
    if (!session) return toLogin(req, expired);
    if (!roleCanAccess(session.user.role, path)) {
      const url = new URL('/unauthorized', req.url);
      url.searchParams.set('from', path);
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  if (session && SIGNED_OUT_ONLY.some((p) => under(path, p))) {
    return NextResponse.redirect(new URL(ROLE_HOME[session.user.role], req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/pos/:path*', '/kiosk/:path*', '/login', '/signup', '/accept-invite/:path*'],
};
