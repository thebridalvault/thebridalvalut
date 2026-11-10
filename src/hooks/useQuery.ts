'use client';

import { useCallback } from 'react';
import useSWR, { mutate } from 'swr';

export interface QueryOptions {
  /** Poll while the tab is visible (paused when hidden). */
  refreshInterval?: number;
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
export function useQuery<T>(key: string | null, fetcher: () => Promise<T>, options: QueryOptions = {}): QueryState<T> {
  // Only pass what's set: an undefined option would override the DataProvider default.
  const config = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
  const { data, error, isLoading, isValidating, mutate } = useSWR<T>(key, () => fetcher(), config);
  const reload = useCallback(() => void mutate(), [mutate]);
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
