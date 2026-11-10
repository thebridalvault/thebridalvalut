import { auth } from '@/lib/auth';
import { addDays, diffDays } from '@/lib/day';
import { KIOSK_DATE_CHECK_MAX_DAYS, kioskAvailabilityQuerySchema, kioskCatalogueQuerySchema, kioskExitSchema, wishlistCreateSchema } from '@/validators/kiosk';
import { ApiError } from '../errors';
import type { KioskService } from '../kiosk';
import type { KioskProductDTO, ProductDTO } from '../types';
import { checkCart } from './availability';
import { checkProducts, mockDb, notFound, parseInput } from './db';
import { IMAGE_PLACEHOLDERS } from './image-placeholders';
import { clone, isScenario, paginate, simulate } from './scenario';
import { createMockWishlist } from './wishlists';

/*
 * Kiosk endpoints (api-contract §3.8, Phase 8). Device scope: the `tbv_device` cookie (set by
 * pairing, or by the mock "demo kiosk" button on /kiosk/pair) or an Admin previewing. These are
 * the reference behaviour for the route handlers (docs/PROGRESS.md, wishlist contract).
 */

const DEVICE_COOKIE = /(?:^|;\s*)tbv_device=/;

async function requireDevice() {
  if (typeof document !== 'undefined' && DEVICE_COOKIE.test(document.cookie)) return;
  const session = await auth.getSession();
  if (session?.user.role === 'admin') return;
  throw new ApiError('DEVICE_REVOKED', 'This kiosk isn’t paired any more. Please ask a member of our team.', 401);
}

/** What a customer may see: active, shown on the kiosk, and at least one unit in use (D-108). */
const visible = (p: ProductDTO) => p.status === 'active' && p.showOnKiosk && p.usableQty > 0;

function toKiosk(p: ProductDTO, showPrices: boolean): KioskProductDTO {
  const category = mockDb().categories.find((c) => c.id === p.category);
  return clone({
    id: p.id,
    name: p.name,
    category: p.category,
    categoryName: category?.name ?? '',
    ...(p.description ? { description: p.description } : {}),
    images: p.images.map((i) => ({ ...i, ...(IMAGE_PLACEHOLDERS[i.url] ? { placeholder: IMAGE_PLACEHOLDERS[i.url] } : {}) })),
    ...(p.size ? { size: p.size } : {}),
    ...(p.colour ? { colour: p.colour } : {}),
    tags: p.tags ?? [],
    sellable: p.sellable,
    rentable: p.rentable,
    ...(showPrices && p.sellable && p.salePrice !== undefined ? { salePrice: p.salePrice } : {}),
    ...(showPrices && p.rentable && p.rentalPrice !== undefined ? { rentalPrice: p.rentalPrice } : {}),
    rentalPriceUnit: p.rentalPriceUnit,
  });
}

/** The prices a product shows for a mode: rent → rental price, sale → sale price, none → both. */
function pricesFor(p: ProductDTO, mode?: 'rent' | 'sale'): number[] {
  const rent = p.rentable && p.rentalPrice !== undefined ? [p.rentalPrice] : [];
  const sale = p.sellable && p.salePrice !== undefined ? [p.salePrice] : [];
  return mode === 'rent' ? rent : mode === 'sale' ? sale : [...rent, ...sale];
}

const lower = (s: string) => s.toLocaleLowerCase('en');
const inList = (value: string | undefined, list: string[]) => list.length === 0 || (value !== undefined && list.some((x) => lower(x) === lower(value)));

/* D-170: five wrong PINs lock the exit for a minute. */
let pinFailures = 0;
let pinLockedUntil = 0;

export const mockKiosk: KioskService = {
  async settings() {
    await simulate();
    await requireDevice();
    const s = mockDb().settings;
    return {
      storeName: s.storeName,
      locale: s.locale,
      timezone: s.timezone,
      currency: s.currency,
      currencyMinorDigits: s.currencyMinorDigits,
      showPrices: s.kiosk.showPrices,
      idleSeconds: s.kiosk.idleSeconds,
      wishlistTtlHours: s.wishlistTtlHours,
    };
  },

  async catalogue(query) {
    await simulate();
    await requireDevice();
    const q = parseInput(kioskCatalogueQuerySchema, query);
    const db = mockDb();
    const showPrices = db.settings.kiosk.showPrices;
    const words = q.q ? lower(q.q).split(/\s+/).filter(Boolean) : [];
    const categoryName = (id: string) => db.categories.find((c) => c.id === id)?.name ?? '';
    const rows = db.products.filter((p) => {
      if (!visible(p)) return false;
      if (q.category && p.category !== q.category) return false;
      if (q.mode === 'rent' && !p.rentable) return false;
      if (q.mode === 'sale' && !p.sellable) return false;
      if (!inList(p.colour, q.colour) || !inList(p.size, q.size)) return false;
      if (q.tag.length && !(p.tags ?? []).some((t) => inList(t, q.tag))) return false;
      if (showPrices && (q.priceMin !== undefined || q.priceMax !== undefined)) {
        const inRange = pricesFor(p, q.mode).some((x) => (q.priceMin === undefined || x >= q.priceMin) && (q.priceMax === undefined || x < q.priceMax));
        if (!inRange) return false;
      }
      if (words.length) {
        const hay = lower([p.name, p.colour, categoryName(p.category), ...(p.tags ?? [])].filter(Boolean).join(' '));
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
    const price = (p: ProductDTO) => Math.min(...pricesFor(p, q.mode), Number.MAX_SAFE_INTEGER);
    const sort = !showPrices && q.sort.startsWith('price') ? 'newest' : q.sort;
    // Ids grow with creation time, so "newest" is id descending; the server sorts by createdAt.
    rows.sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name) : sort === 'price_asc' ? price(a) - price(b) : sort === 'price_desc' ? price(b) - price(a) : b.id.localeCompare(a.id)
    );
    const page = paginate(rows, q.page, q.pageSize);
    return { ...page, items: page.items.map((p) => toKiosk(p, showPrices)) };
  },

  async facets() {
    await simulate();
    await requireDevice();
    const db = mockDb();
    const rows = isScenario('empty') ? [] : db.products.filter(visible);
    const distinct = (values: (string | undefined)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b));
    const prices = rows.flatMap((p) => pricesFor(p));
    return {
      categories: db.categories.map((c) => ({ id: c.id, name: c.name, count: rows.filter((p) => p.category === c.id).length })).filter((c) => c.count > 0),
      colours: distinct(rows.map((p) => p.colour)),
      sizes: distinct(rows.map((p) => p.size)),
      tags: distinct(rows.flatMap((p) => p.tags ?? [])),
      ...(db.settings.kiosk.showPrices && prices.length ? { price: { min: Math.min(...prices), max: Math.max(...prices) } } : {}),
    };
  },

  async featured() {
    await simulate();
    await requireDevice();
    const db = mockDb();
    // D-171: the pieces Admin featured; with none featured, the newest kiosk pieces with a photo.
    const withPhoto = isScenario('empty') ? [] : db.products.filter((p) => visible(p) && p.images.length > 0).sort((a, b) => b.id.localeCompare(a.id));
    const featured = withPhoto.filter((p) => p.featured);
    const items = (featured.length ? featured : withPhoto).slice(0, 6);
    return { items: items.map((p) => toKiosk(p, db.settings.kiosk.showPrices)) };
  },

  async product(id) {
    await simulate();
    await requireDevice();
    const db = mockDb();
    const p = db.products.find((x) => x.id === id);
    if (!p || !visible(p)) throw notFound('item');
    return { product: toKiosk(p, db.settings.kiosk.showPrices) };
  },

  async availability(id, range) {
    await simulate();
    await requireDevice();
    const { from, to } = parseInput(kioskAvailabilityQuerySchema, range);
    const db = mockDb();
    if (from < db.today) throw new ApiError('VALIDATION_FAILED', 'Choose dates from today onwards.', 400);
    if (diffDays(from, to) + 1 > KIOSK_DATE_CHECK_MAX_DAYS) throw new ApiError('VALIDATION_FAILED', `Choose up to ${KIOSK_DATE_CHECK_MAX_DAYS} days.`, 400);
    if (from > addDays(db.today, 730)) throw new ApiError('VALIDATION_FAILED', 'Choose dates within the next two years.', 400);
    const p = db.products.find((x) => x.id === id);
    if (!p || !visible(p)) throw notFound('item');
    if (!p.rentable) return { from, to, status: 'not_rentable' };
    // The same rule as checkout (CLAUDE.md): one unit free on every day of [from, to + buffer].
    const [line] = checkCart([{ type: 'rental', productId: id, qty: 1, startDate: from, endDate: to }], checkProducts(), db.bookings, db.today).lines;
    return { from, to, status: line && (line.status === 'available' || line.status === 'last_one') ? 'free' : 'booked' };
  },

  async createWishlist(input, idempotencyKey) {
    await simulate();
    await requireDevice();
    const data = parseInput(wishlistCreateSchema, input);
    const db = mockDb();
    if (data.eventDate && data.eventDate < db.today) throw new ApiError('VALIDATION_FAILED', 'The event date has already passed. Choose another.', 400, { field: 'eventDate' });
    // Gone, hidden, or no longer offered the way the customer chose (D-185).
    const gone = data.items
      .filter((i) => {
        const p = db.products.find((x) => x.id === i.productId);
        return !p || !visible(p) || (i.mode === 'rent' ? !p.rentable : !p.sellable);
      })
      .map((i) => i.productId);
    if (gone.length) {
      throw new ApiError('VALIDATION_FAILED', gone.length === 1 ? 'One item is no longer available.' : `${gone.length} items are no longer available.`, 400, { unavailableProductIds: gone });
    }
    // The shared dev store keeps the list, so the POS on another device sees it (D-187); it replays the same key.
    return createMockWishlist(data, db.settings.wishlistTtlHours, idempotencyKey);
  },

  async verifyExitPin(pin) {
    await simulate();
    await requireDevice();
    const now = Date.now();
    if (pinLockedUntil > now) {
      const retryAfterSec = Math.ceil((pinLockedUntil - now) / 1000);
      throw new ApiError('RATE_LIMITED', `Too many tries. Wait ${retryAfterSec} seconds.`, 429, { retryAfterSec });
    }
    const { pin: entered } = parseInput(kioskExitSchema, { pin });
    if (entered !== mockDb().kioskExitPin) {
      pinFailures += 1;
      if (pinFailures >= 5) {
        pinFailures = 0;
        pinLockedUntil = now + 60_000;
        throw new ApiError('RATE_LIMITED', 'Too many tries. Wait 60 seconds.', 429, { retryAfterSec: 60 });
      }
      throw new ApiError('INVALID_PIN', 'That PIN isn’t right.', 403, { attemptsLeft: 5 - pinFailures });
    }
    pinFailures = 0;
    return { ok: true };
  },
};
