'use client';

import { useCallback } from 'react';
import { preload, useSWRConfig } from 'swr';
import { pagedKey } from '@/hooks/usePagedList';
import { api } from '@/services';
import { preloadRevenueChart } from './LazyRevenueChart';

/*
 * Data prefetch for admin routes (D-95). Hovering or focusing a sidebar link warms the
 * cache entries the page reads first, using the exact keys the pages build, so the page
 * usually renders with data on its first frame. Kept free of page imports so the shell
 * bundle stays small.
 */

export const LIST_PAGE_SIZE = { products: 24, bookings: 20, customers: 15, users: 10, recentBookings: 8 } as const;
export const DEFAULT_REVENUE_RANGE = '30';
export const revenueKey = (range: string) => `revenue:${range}`;
export const recentBookingsKey = (page: number) => `recent-bookings:${page}`;

type Entry = [key: string, fetcher: () => Promise<unknown>];

const ROUTES: Record<string, () => Entry[]> = {
  '/admin': () => [
    ['dashboard', () => api.dashboard.get()],
    [revenueKey(DEFAULT_REVENUE_RANGE), () => api.reports.revenue({ days: Number(DEFAULT_REVENUE_RANGE) })],
    [recentBookingsKey(1), () => api.bookings.list({ page: 1, pageSize: LIST_PAGE_SIZE.recentBookings })],
  ],
  '/admin/inventory': () => [
    // The list's unfiltered query: its undefined filters serialise to {} in the key, like this.
    [pagedKey('products', {}, 1, LIST_PAGE_SIZE.products), () => api.products.list({ page: 1, pageSize: LIST_PAGE_SIZE.products })],
    ['categories', () => api.categories.list()],
    ['products-facets', () => api.products.facets()],
  ],
  '/admin/bookings': () => [
    [pagedKey('bookings', {}, 1, LIST_PAGE_SIZE.bookings), () => api.bookings.list({ page: 1, pageSize: LIST_PAGE_SIZE.bookings })],
    // The status tabs' counts for the unfiltered list (same key BookingsList builds).
    ['booking-counts:{}', () => api.bookings.counts({})],
  ],
  '/admin/customers': () => [[pagedKey('customers', {}, 1, LIST_PAGE_SIZE.customers), () => api.customers.list({ page: 1, pageSize: LIST_PAGE_SIZE.customers })]],
  '/admin/reports': () => [[revenueKey(DEFAULT_REVENUE_RANGE), () => api.reports.revenue({ days: Number(DEFAULT_REVENUE_RANGE) })]],
  '/admin/staff': () => [[pagedKey('users', {}, 1, LIST_PAGE_SIZE.users), () => api.users.list({ page: 1, pageSize: LIST_PAGE_SIZE.users })]],
  '/admin/settings': () => [
    ['settings', () => api.settings.get()],
    ['categories', () => api.categories.list()],
  ],
};

/** Returns a function that warms a route's data, skipping keys already cached. */
export function usePrefetchRoute() {
  const { cache } = useSWRConfig();
  return useCallback(
    (href: string) => {
      if (href === '/admin' || href === '/admin/reports') void preloadRevenueChart();
      // Settings opens on Store profile by default; its form is a separate chunk.
      if (href === '/admin/settings') void import('@/app/(admin)/admin/settings/StoreProfileTab');
      for (const [key, fetcher] of ROUTES[href]?.() ?? []) {
        if (cache.get(key)?.data === undefined) void preload(key, fetcher).catch(() => {});
      }
    },
    [cache]
  );
}
