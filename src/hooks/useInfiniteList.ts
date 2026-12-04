'use client';

import { useCallback, useLayoutEffect } from 'react';
import useSWRInfinite from 'swr/infinite';
import type { Paged } from '@/services';
import { pagedKey } from './usePagedList';
import { useSeedHold } from '@/components/QuerySeed';
import { useSeeded } from './useQuery';

/**
 * A server-paged list shown as one growing list (kiosk catalogue, D-172). Same SWR cache and
 * page keys as usePagedList; `loadMore()` fetches the next page. When the filters change, the
 * old items stay on screen (`stale`, dim them) until page 1 of the new filters lands.
 */
export function useInfiniteList<T, F extends object>(name: string, filters: F, fetcher: (args: F & { page: number; pageSize: number }) => Promise<Paged<T>>, pageSize = 24) {
  // In a Seeded fallback: loading, no request.
  const hold = useSeedHold();
  const getKey = (index: number, previous: Paged<T> | null) => (hold || (previous && previous.page * previous.pageSize >= previous.total) ? null : pagedKey(name, filters, index + 1, pageSize));
  // Page 1 sent with the page (QuerySeed), cached under its page key like a fetched one.
  const first = useSeeded<Paged<T>>(hold ? null : pagedKey(name, filters, 1, pageSize));
  const { data, error, size, setSize, isLoading, isValidating, mutate } = useSWRInfinite<Paged<T>>(
    getKey,
    // The page number is the second-to-last segment of the key.
    (key: string) => fetcher({ ...filters, page: Number(key.split(':').at(-2)), pageSize }),
    first === undefined ? { revalidateFirstPage: false } : { revalidateFirstPage: false, fallbackData: [first], revalidateOnMount: false }
  );
  // The list's own cache entry holds the pages too: give it the seeded first page, or the next render (no fallback) would be empty.
  useLayoutEffect(() => {
    if (first !== undefined) void mutate([first], { revalidate: false });
  }, [first, mutate]);
  const total = data?.[0]?.total ?? 0;
  const items = data?.flatMap((p) => p.items) ?? [];
  const hasMore = items.length < total;
  const loadingMore = !isLoading && size > (data?.length ?? 0);
  const loadMore = useCallback(() => {
    if (!isValidating && hasMore) void setSize((s) => s + 1);
  }, [hasMore, isValidating, setSize]);
  return {
    items,
    total,
    error,
    hasMore,
    loadMore,
    loadingMore,
    /** Nothing to show yet: first load. */
    pending: hold || (isLoading && data === undefined),
    /** Showing the previous filters' items while the new ones load. */
    stale: isLoading && data !== undefined,
    reload: () => void mutate(),
  };
}
