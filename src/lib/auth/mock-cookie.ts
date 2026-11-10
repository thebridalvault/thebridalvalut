import type { Session } from './types';

/*
 * MOCK ONLY. The mock session lives in a readable cookie so proxy.ts (server) can guard
 * routes the same way it will with NextAuth's JWT cookie. Not signed, not httpOnly:
 * never use outside NEXT_PUBLIC_API_MODE=mock.
 */
export const MOCK_SESSION_COOKIE = 'tbv_mock_session';

export function encodeSession(session: Session): string {
  return btoa(encodeURIComponent(JSON.stringify(session)));
}

export function decodeSession(value: string | undefined | null): Session | null {
  if (!value) return null;
  try {
    const s = JSON.parse(decodeURIComponent(atob(value))) as Session;
    return s?.user?.role && s.expires ? s : null;
  } catch {
    return null;
  }
}

export function isExpired(session: Session, now = Date.now()): boolean {
  return Date.parse(session.expires) <= now;
}
