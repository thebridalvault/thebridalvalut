import { preload } from 'swr';
import { pagedKey } from '@/hooks/usePagedList';
import { api, type KioskProductDTO } from '@/services';
import type { KioskCatalogueQuery } from '@/validators/kiosk';

/*
 * Kiosk cache keys and fetchers, shared by the screens and the prefetch on the attract screen,
 * so a prefetched answer is the one the catalogue reads. All start with `kiosk:`.
 */

export const CATALOGUE_PAGE_SIZE = 24;

/** The catalogue's filters as the service takes them (lists are comma-separated). */
export type CatalogueFilters = Omit<KioskCatalogueQuery, 'page' | 'pageSize'>;

export const DEFAULT_FILTERS: CatalogueFilters = { sort: 'newest' };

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

export const fetchCatalogue = (args: CatalogueFilters & { page: number; pageSize: number }) => api.kiosk.catalogue(args);

/** Warms the first catalogue screen (attract screen, D-174): settings, facets and page 1. */
export function prefetchCatalogue() {
  void preload(kioskKeys.settings, () => api.kiosk.settings());
  void preload(kioskKeys.facets, () => api.kiosk.facets());
  // useSWRInfinite picks up a preloaded request by its page key, so the grid's first page reuses this one.
  void preload(pagedKey(kioskKeys.catalogue, DEFAULT_FILTERS, 1, CATALOGUE_PAGE_SIZE), () => fetchCatalogue({ ...DEFAULT_FILTERS, page: 1, pageSize: CATALOGUE_PAGE_SIZE }));
}

export interface PriceLine {
  label: 'Rent' | 'Buy';
  amount: number;
  /** "per day" for day-priced rentals. */
  unit?: string;
}

/** The prices a product shows, rent first. Empty when the store hides prices (OQ-11). */
export function priceLines(p: Pick<KioskProductDTO, 'rentalPrice' | 'salePrice' | 'rentalPriceUnit'>): PriceLine[] {
  const lines: PriceLine[] = [];
  if (p.rentalPrice !== undefined) lines.push({ label: 'Rent', amount: p.rentalPrice, ...(p.rentalPriceUnit === 'per_day' ? { unit: 'per day' } : {}) });
  if (p.salePrice !== undefined) lines.push({ label: 'Buy', amount: p.salePrice });
  return lines;
}

/** "For rent", "To buy" or "Rent or buy". */
export const modeLabel = (p: Pick<KioskProductDTO, 'rentable' | 'sellable'>) => (p.rentable && p.sellable ? 'Rent or buy' : p.rentable ? 'For rent' : 'To buy');
