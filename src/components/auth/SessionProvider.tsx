'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { auth, type Session } from '@/lib/auth';
import { useDevLocationState } from '@/hooks/useDevLocationState';
import { PASSWORD_CHANGE_EVENT, PASSWORD_CHANGE_PATH, UNAUTHENTICATED_EVENT } from '@/services/http';

type Status = 'loading' | 'authenticated' | 'unauthenticated';

interface SessionContextValue {
  status: Status;
  session: Session | null;
  /** True when a signed-in session ended without the person signing out. */
  expired: boolean;
  /** Re-reads the session; resolves with it (null when signed out). */
  refresh: () => Promise<Session | null>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

const CHECK_EVERY_MS = 30_000;

/**
 * Client view of the session (NextAuth's SessionProvider plays this role in live mode).
 * Re-checks every 30 s and when the tab regains focus, so an expired session is noticed
 * while someone is idle at the counter.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [expired, setExpired] = useState(false);
  const hadSession = useRef(false);
  const signingOut = useRef(false);

  const apply = useCallback((s: Session | null) => {
    if (s) {
      hadSession.current = true;
      setExpired(false);
    } else if (hadSession.current && !signingOut.current) {
      setExpired(true);
    }
    setSession(s);
    setStatus(s ? 'authenticated' : 'unauthenticated');
  }, []);

  const refresh = useCallback(
    () =>
      auth
        .getSession()
        .catch(() => null)
        .then((s) => (apply(s), s)),
    [apply]
  );

  const signOut = useCallback(async () => {
    signingOut.current = true;
    await auth.signOut();
    hadSession.current = false;
    setSession(null);
    setStatus('unauthenticated');
  }, []);

  useEffect(() => {
    void auth.getSession().catch(() => null).then(apply);
    const id = window.setInterval(refresh, CHECK_EVERY_MS);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    // A handler said 401 (session ended or user deactivated): check now instead of at the next tick.
    window.addEventListener(UNAUTHENTICATED_EVENT, onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(UNAUTHENTICATED_EVENT, onFocus);
    };
  }, [apply, refresh]);

  // Re-check on every navigation, so sign-in / invite / setup redirects show the new user at once.
  const pathname = usePathname();
  const router = useRouter();

  // A handler said this first sign-in must change its password first (D-343): go there.
  useEffect(() => {
    const onChange = () => {
      if (window.location.pathname !== '/account/security') router.push(PASSWORD_CHANGE_PATH);
    };
    window.addEventListener(PASSWORD_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(PASSWORD_CHANGE_EVENT, onChange);
  }, [router]);
  useEffect(() => {
    void auth.getSession().catch(() => null).then(apply);
  }, [pathname, apply]);

  // Dev: ?state=session-expired shows the modal without waiting for a real expiry.
  const devExpired = useDevLocationState(['session-expired'] as const) !== null;
  const value = useMemo(
    () => ({ status, session, expired: expired || devExpired, refresh, signOut }),
    [status, session, expired, devExpired, refresh, signOut]
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>');
  return ctx;
}
