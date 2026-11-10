import type { KioskSort } from '@/validators/kiosk';
import type { CatalogueFilters } from './data';

/** What the customer has chosen on the catalogue (K-03). Converted to the service query by toQuery(). */
export interface Filters {
  category?: string;
  mode?: 'rent' | 'sale';
  colours: string[];
  sizes: string[];
  tags: string[];
  /** Minor units; either end may be open. */
  price?: PriceBand;
  sort: KioskSort;
}

export interface PriceBand {
  min?: number;
  max?: number;
}

export const EMPTY_FILTERS: Filters = { colours: [], sizes: [], tags: [], sort: 'newest' };

/** Fixed key order, so the same choices always make the same cache key (and match the prefetch). */
export function toQuery(f: Filters, q: string): CatalogueFilters {
  return {
    sort: f.sort,
    ...(q ? { q } : {}),
    ...(f.category ? { category: f.category } : {}),
    ...(f.mode ? { mode: f.mode } : {}),
    ...(f.colours.length ? { colour: f.colours.join(',') } : {}),
    ...(f.sizes.length ? { size: f.sizes.join(',') } : {}),
    ...(f.tags.length ? { tag: f.tags.join(',') } : {}),
    ...(f.price?.min !== undefined ? { priceMin: f.price.min } : {}),
    ...(f.price?.max !== undefined ? { priceMax: f.price.max } : {}),
  };
}

/** Filters chosen in the drawer (not category, mode or sort, which sit on the toolbar). */
export const drawerCount = (f: Filters) => f.colours.length + f.sizes.length + f.tags.length + (f.price ? 1 : 0);

export const toggleIn = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/** Two significant figures in major units, e.g. 2,092.40 → 2,100. */
function nice(minor: number, minorDigits: number): number {
  const unit = 10 ** minorDigits;
  const major = minor / unit;
  if (major <= 0) return 0;
  const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(major)) - 1);
  return Math.round(major / magnitude) * magnitude * unit;
}

/**
 * Four price bands from the catalogue's lowest to highest price (D-177). Bridal prices spread over
 * orders of magnitude (a gajra to a bridal lehenga), so the cut points are spaced geometrically.
 */
export function priceBands(range: { min: number; max: number }, minorDigits: number): PriceBand[] {
  const min = Math.max(range.min, 10 ** minorDigits);
  if (range.max <= min) return [];
  const ratio = range.max / min;
  const cuts = [...new Set([1, 2, 3].map((k) => nice(min * ratio ** (k / 4), minorDigits)))].filter((c) => c > range.min && c < range.max);
  if (!cuts.length) return [];
  return [{ max: cuts[0] }, ...cuts.slice(1).map((c, i) => ({ min: cuts[i], max: c })), { min: cuts[cuts.length - 1] }];
}

export const sameBand = (a?: PriceBand, b?: PriceBand) => a?.min === b?.min && a?.max === b?.max;

export function bandLabel(b: PriceBand, money: (minor: number) => string): string {
  if (b.min === undefined && b.max !== undefined) return `Under ${money(b.max)}`;
  if (b.max === undefined && b.min !== undefined) return `${money(b.min)} and over`;
  return `${money(b.min ?? 0)} to ${money(b.max ?? 0)}`;
}

export const SORT_LABELS: Record<KioskSort, string> = {
  newest: 'Newest first',
  price_asc: 'Price: low to high',
  price_desc: 'Price: high to low',
  name: 'Name, A to Z',
};
