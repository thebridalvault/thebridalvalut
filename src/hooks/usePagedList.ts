'use client';

import { useState } from 'react';
import type { Paged } from '@/services';
import { pagedKey } from '@/lib/query-keys';
import { useQuery } from './useQuery';

export { pagedKey };

/**
 * A server-paged list (Paged<T>): fetches `filters` + page, goes back to page 1 whenever
 * the filters change, and keeps the previous rows visible (dimmed) while the next set loads.
 */
export function usePagedList<T, F extends object>(name: string, filters: F, fetcher: (args: F & { page: number; pageSize: number }) => Promise<Paged<T>>, pageSize = 25) {
  const filterKey = `${name}:${JSON.stringify(filters)}`;
  const [paging, setPaging] = useState({ key: filterKey, page: 1 });
  const page = paging.key === filterKey ? paging.page : 1;
  const query = useQuery(pagedKey(name, filters, page, pageSize), () => fetcher({ ...filters, page, pageSize }));
  return {
    ...query,
    page,
    pageSize,
    setPage: (p: number) => setPaging({ key: filterKey, page: p }),
    /** Props for DataTable: skeleton only on a first load, dim while switching pages or filters. */
    tableState: { loading: query.pending && query.data === undefined, refreshing: query.stale },
  };
}
