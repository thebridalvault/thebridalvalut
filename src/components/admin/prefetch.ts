'use client';

import { useCallback } from 'react';
import { preload, useSWRConfig } from 'swr';
import { DEFAULT_REVENUE_RANGE, LIST_PAGE_SIZE, NOTIFICATION_STATS_KEY, pagedKey, revenueKey, recentBookingsKey } from '@/lib/query-keys';
import { api } from '@/services';
import { preloadRevenueChart } from './LazyRevenueChart';

export { DEFAULT_REVENUE_RANGE, LIST_PAGE_SIZE, revenueKey, recentBookingsKey };

/*
 * Data prefetch for admin routes (D-95). Hovering or focusing a sidebar link warms the
 * cache entries the page reads first, using the exact keys the pages build, so the page
 * usually renders with data on its first frame. Kept free of page imports so the shell
 * bundle stays small.
 */

/** Reports (D-203): one cache entry per report and query; keys sorted so the same query is the same key. */
export const reportKey = (name: string, query: object = {}) =>
  `report:${name}:${JSON.stringify(Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b))))}`;
/** What /admin/reports opens on: revenue for the last 30 days by day, against the 30 before. */
export const DEFAULT_REPORT_QUERY = { preset: '30d', compare: 'previous' } as const;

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
  '/admin/notifications': () => [
    [pagedKey('notifications', {}, 1, LIST_PAGE_SIZE.notifications), () => api.notifications.list({ page: 1, pageSize: LIST_PAGE_SIZE.notifications })],
    [NOTIFICATION_STATS_KEY, () => api.notifications.stats()],
  ],
  '/admin/reports': () => [[reportKey('revenue', { ...DEFAULT_REPORT_QUERY, group: 'day' }), () => api.reports.revenue({ ...DEFAULT_REPORT_QUERY, group: 'day' })]],
  '/admin/staff': () => [[pagedKey('users', {}, 1, LIST_PAGE_SIZE.users), () => api.users.list({ page: 1, pageSize: LIST_PAGE_SIZE.users })]],
  // Same key as DevicesList (DEVICES_KEY); not imported, to keep page code out of the shell.
  '/admin/devices': () => [['devices', () => api.devices.list()]],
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
