'use client';

import { use, useCallback, useLayoutEffect } from 'react';
import useSWR, { mutate, useSWRConfig } from 'swr';
import { useSeed, useSeedHold } from '@/components/QuerySeed';

export interface QueryOptions<T = unknown> {
  /** Poll while the tab is visible (paused when hidden); a function decides from the latest data (0 stops). */
  refreshInterval?: number | ((latest: T | undefined) => number);
  /** Refresh when the tab regains focus. Default true. */
  revalidateOnFocus?: boolean;
}

export interface QueryState<T> {
  /** Data for this key, or (while it loads) the previous key's data, so screens don't flash. */
  data: T | undefined;
  /** The latest error. Set alongside `data` when a background refresh fails (show a stale banner). */
  error: unknown;
  /** Any request in flight, including background refreshes. */
  loading: boolean;
  /** Nothing cached for this key yet; `data`, if any, belongs to the previous key. */
  pending: boolean;
  /** `data` is from the previous key while this one loads (dim it, don't hide it). */
  stale: boolean;
  /** Fetch again now. */
  reload: () => void;
}

/**
 * Cached service call (D-91, SWR under the hood; policy in DataProvider). `key` names the
 * request and must change whenever its arguments do; pass null to skip. Results are shared
 * by every component using the same key and reused on revisits while refreshed in the background.
 */
export function useQuery<T>(key: string | null, fetcher: () => Promise<T>, options: QueryOptions<T> = {}): QueryState<T> {
  // Only pass what's set: an undefined option would override the DataProvider default.
  const config = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
  // In a Seeded fallback the screen only shows its loading state: no request (the seeded copy has the data).
  const hold = useSeedHold();
  const seeded = useSeeded<T>(hold ? null : key);
  const { data, error, isLoading, isValidating, mutate } = useSWR<T>(hold ? null : key, () => fetcher(), seeded === undefined ? config : { ...config, fallbackData: seeded, revalidateOnMount: false });
  const reload = useCallback(() => void mutate(), [mutate]);
  if (hold) return { data: undefined, error: undefined, loading: true, pending: true, stale: false, reload };
  return {
    data,
    error,
    loading: isValidating,
    pending: isLoading,
    stale: isLoading && data !== undefined,
    reload,
  };
}

/**
 * The page's first data for `key` (QuerySeed), while nothing is cached for it: waits for it (the
 * route's loading.tsx shows meanwhile), then puts it in the cache so invalidate() and polling
 * treat it like any answer. Undefined when there is no seed, the cache already has data (a
 * revisit: SWR shows that and refreshes it as before), or the seeded read failed.
 */
export function useSeeded<T>(key: string | null): T | undefined {
  const seed = useSeed(key);
  const { cache } = useSWRConfig();
  const empty = key !== null && cache.get(key)?.data === undefined;
  const value = seed && empty ? (use(seed) as T | null) : null;
  const seeded = value ?? undefined;
  useLayoutEffect(() => {
    if (key && seeded !== undefined && cache.get(key)?.data === undefined) void mutate(key, seeded, { revalidate: false });
  }, [key, seeded, cache]);
  return seeded;
}

/**
 * Marks every cached query whose key starts with `prefix` as stale and refetches the ones on
 * screen. Call after a change, e.g. invalidate('users:') so every page of the staff list updates.
 */
export function invalidate(prefix: string) {
  return mutate((key) => typeof key === 'string' && key.startsWith(prefix));
}

/**
 * Puts a value the server just returned into the cache for `key` without refetching, e.g. the
 * saved product after a PATCH, so the next screen shows it on its first frame.
 */
export function setQueryData<T>(key: string, data: T) {
  return mutate(key, data, { revalidate: false });
}
