'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { SWRConfig, useSWRConfig, type SWRConfiguration } from 'swr';
import { useSession } from '@/components/auth/SessionProvider';
import { ApiError } from '@/services/errors';

/*
 * Client data cache for every service call (D-91). Requests with the same key share one
 * in-flight promise and one cached answer; revisiting a screen renders the cached data at
 * once and refreshes it in the background (stale-while-revalidate).
 */
const config: SWRConfiguration = {
  dedupingInterval: 5_000, // identical calls within 5 s share one request
  focusThrottleInterval: 15_000, // refresh on tab focus at most every 15 s
  keepPreviousData: true, // a new page or filter keeps the old rows on screen until the new ones land
  errorRetryCount: 2,
  // 4xx answers won't change on retry; network and 5xx errors get two backed-off retries.
  shouldRetryOnError: (e: unknown) => !(e instanceof ApiError && e.status >= 400 && e.status < 500),
};

/**
 * Empties the cache when the signed-in person changes away from someone, so nobody sees the
 * previous user's data. Signing in from signed out (null → id) clears nothing: the session
 * check that reports the new user lands after the next page has already sent its requests
 * with the new session, and wiping those mid-flight made SWR drop their answers, leaving the
 * page on its skeleton until a window focus refetched it. When one user replaces another, the
 * queries on screen refetch at once instead of waiting empty.
 */
function CacheGuard() {
  const { session, status } = useSession();
  const { mutate } = useSWRConfig();
  const userId = status === 'loading' ? undefined : (session?.user.id ?? null);
  const previous = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (userId === undefined) return;
    const before = previous.current;
    previous.current = userId;
    if (before && before !== userId) void mutate(() => true, undefined, { revalidate: userId !== null });
  }, [userId, mutate]);
  return null;
}

export function DataProvider({ children }: { children: ReactNode }) {
  return (
    <SWRConfig value={config}>
      <CacheGuard />
      {children}
    </SWRConfig>
  );
}
