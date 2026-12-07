/*
 * Client cache keys (D-91) that pages also build on the server, to hand a screen its first data
 * with the page (src/components/QuerySeed.tsx, docs/performance). No 'use client' and no imports,
 * so server components can read them; the hooks and screens re-export them from where they were.
 */

/** Cache key for one page of a list. Prefetching (src/components/admin/prefetch.ts) builds the same key. */
export const pagedKey = (name: string, filters: object, page: number, pageSize: number) => `${name}:${JSON.stringify(filters)}:${page}:${pageSize}`;

export const LIST_PAGE_SIZE = { products: 24, bookings: 20, customers: 15, orders: 20, users: 10, recentBookings: 8, notifications: 20 } as const;
/** This month's WhatsApp message counts (the Messages page and the dashboard's failed panel). */
export const NOTIFICATION_STATS_KEY = 'wa:stats';
export const DEFAULT_REVENUE_RANGE = '30';
export const revenueKey = (range: string) => `revenue:${range}`;
export const recentBookingsKey = (page: number) => `recent-bookings:${page}`;

/** StoreProvider's store-wide formatting values. */
export const PUBLIC_SETTINGS_KEY = 'settings/public';
export const customerKey = (id: string) => `customer:${id}`;
export const customerDuplicatesKey = (id: string) => `customer-duplicates:${id}`;
export const productKey = (id: string) => `product:${id}`;
export const availabilityKey = (id: string, from: string, to: string) => `availability:${id}:${from}:${to}`;

/** Cache key of the POS kiosk queue (D-186). Refreshed every 10 s and after every open or dismiss. */
export const QUEUE_KEY = 'wishlists:queue';

export const kioskKeys = {
  settings: 'kiosk:settings',
  facets: 'kiosk:facets',
  featured: 'kiosk:featured',
  catalogue: 'kiosk:catalogue',
  product: (id: string) => `kiosk:product:${id}`,
  /** Prefix cleared by the idle reset: these hold a customer's dates. */
  availabilityPrefix: 'kiosk:availability:',
  availability: (id: string, from: string, to: string) => `kiosk:availability:${id}:${from}:${to}`,
} as const;
export const CATALOGUE_PAGE_SIZE = 24;
