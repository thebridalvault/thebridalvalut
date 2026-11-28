import 'server-only';
import mongoose, { type ClientSession, type PipelineStage } from 'mongoose';
import { addDays, diffDays, type IsoDay } from '@/lib/dates';
import { KIOSK_DATE_CHECK_MAX_DAYS } from '@/lib/kiosk-constants';
import { Category } from '@/models/Category';
import { Product } from '@/models/Product';
import { RateLimit } from '@/models/RateLimit';
import type { KioskAvailability, KioskFacets, KioskImage, KioskProductDTO, KioskSettings, Paged } from '@/services/types';
import type { z } from 'zod';
import type { kioskCatalogueQuerySchema } from '@/validators/kiosk';
import type { AuditEntry } from './audit';
import { pepperHash, verifySecret } from './crypto';
import { ApiFailure, failures } from './errors';
import { freeForDates, storeToday } from './product-availability';
import { clear, hit } from './rate-limit';
import { getStoreSettings, type StoredSettings } from './settings';

/*
 * The kiosk's reads (api-contract §3 B6, D-165–D-171). A customer sees public fields only:
 * KIOSK_PRODUCT_FIELDS is the whole list, and the mapper copies those and nothing else (no SKU,
 * barcode, stock or usable counts, cost, deposit, buffer, status or bookings). Visible means
 * active, shown on the kiosk and at least one usable unit. Prices go only when Settings show them.
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;

/** Every key a KioskProductDTO may carry (the B6 test asserts responses against it). */
export const KIOSK_PRODUCT_FIELDS = ['id', 'name', 'category', 'categoryName', 'description', 'images', 'size', 'colour', 'tags', 'sellable', 'rentable', 'salePrice', 'rentalPrice', 'rentalPriceUnit'] as const;
export const KIOSK_IMAGE_FIELDS = ['url', 'alt', 'placeholder'] as const;

const VISIBLE = { status: 'active', showOnKiosk: true, usableQty: { $gte: 1 } } as const;

/** Only what the mapper reads leaves the database. */
const PROJECTION = { name: 1, category: 1, description: 1, images: 1, size: 1, colour: 1, tags: 1, sellable: 1, rentable: 1, salePrice: 1, rentalPrice: 1, rentalPriceUnit: 1, createdAt: 1 } as const;

interface KioskRow {
  _id: unknown;
  name: string;
  category: unknown;
  description?: string | null;
  images?: { url: string; alt: string; placeholder?: string | null; isPrimary?: boolean | null }[];
  size?: string | null;
  colour?: string | null;
  tags?: string[];
  sellable: boolean;
  rentable: boolean;
  salePrice?: number | null;
  rentalPrice?: number | null;
  rentalPriceUnit: 'per_rental' | 'per_day';
}

const image = (i: NonNullable<KioskRow['images']>[number]): KioskImage => ({ url: i.url, alt: i.alt, ...(i.placeholder ? { placeholder: i.placeholder } : {}) });

export function kioskProductDto(p: KioskRow, categoryName: string, showPrices: boolean): KioskProductDTO {
  // Primary photo first (D-102), as the catalogue card shows images[0].
  const images = [...(p.images ?? [])].sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary))).map(image);
  return {
    id: String(p._id),
    name: p.name,
    category: String(p.category),
    categoryName,
    ...(p.description ? { description: p.description } : {}),
    images,
    ...(p.size ? { size: p.size } : {}),
    ...(p.colour ? { colour: p.colour } : {}),
    tags: p.tags ?? [],
    sellable: p.sellable,
    rentable: p.rentable,
    ...(showPrices && p.sellable && typeof p.salePrice === 'number' ? { salePrice: p.salePrice } : {}),
    ...(showPrices && p.rentable && typeof p.rentalPrice === 'number' ? { rentalPrice: p.rentalPrice } : {}),
    rentalPriceUnit: p.rentalPriceUnit,
  };
}

async function categoryNames(): Promise<Map<string, string>> {
  const rows = await Category.find({}, { name: 1 }).lean();
  return new Map(rows.map((c) => [String(c._id), c.name]));
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactly = (s: string) => new RegExp(`^${escapeRegex(s)}$`, 'i');

/** GET /api/kiosk/settings */
export const kioskSettingsDto = (s: StoredSettings): KioskSettings => ({
  storeName: s.storeName,
  locale: s.locale,
  timezone: s.timezone,
  currency: s.currency,
  currencyMinorDigits: s.currencyMinorDigits,
  showPrices: s.kiosk.showPrices,
  idleSeconds: s.kiosk.idleSeconds,
  wishlistTtlHours: s.wishlistTtlHours,
});

type ParsedCatalogueQuery = z.output<typeof kioskCatalogueQuerySchema>;

function priceRange(field: 'rentalPrice' | 'salePrice', min?: number, max?: number) {
  return { [field]: { ...(min !== undefined ? { $gte: min } : {}), ...(max !== undefined ? { $lt: max } : {}) } };
}

/** GET /api/kiosk/catalogue (D-165): filters and sorts in one aggregation. */
export async function kioskCatalogue(q: ParsedCatalogueQuery): Promise<Paged<KioskProductDTO>> {
  const showPrices = (await getStoreSettings()).kiosk.showPrices;
  const names = await categoryNames();
  const and: Record<string, unknown>[] = [{ ...VISIBLE }];
  if (q.category) and.push({ category: new mongoose.Types.ObjectId(q.category) });
  if (q.mode === 'rent') and.push({ rentable: true });
  if (q.mode === 'sale') and.push({ sellable: true });
  if (q.colour.length) and.push({ colour: { $in: q.colour.map(exactly) } });
  if (q.size.length) and.push({ size: { $in: q.size.map(exactly) } });
  if (q.tag.length) and.push({ tags: { $in: q.tag.map(exactly) } });
  if (showPrices && (q.priceMin !== undefined || q.priceMax !== undefined)) {
    const rent = { rentable: true, ...priceRange('rentalPrice', q.priceMin, q.priceMax) };
    const sale = { sellable: true, ...priceRange('salePrice', q.priceMin, q.priceMax) };
    and.push(q.mode === 'rent' ? rent : q.mode === 'sale' ? sale : { $or: [rent, sale] });
  }
  // Every word must appear in the name, colour, a tag or the category name.
  for (const word of q.q?.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8) ?? []) {
    const re = new RegExp(escapeRegex(word), 'i');
    const cats = [...names].filter(([, n]) => re.test(n)).map(([id]) => new mongoose.Types.ObjectId(id));
    and.push({ $or: [{ name: re }, { colour: re }, { tags: re }, ...(cats.length ? [{ category: { $in: cats } }] : [])] });
  }

  const sort = !showPrices && q.sort.startsWith('price') ? 'newest' : q.sort;
  const price =
    q.mode === 'rent'
      ? '$rentalPrice'
      : q.mode === 'sale'
        ? '$salePrice'
        : { $min: [{ $cond: ['$rentable', '$rentalPrice', null] }, { $cond: ['$sellable', '$salePrice', null] }] };
  const order: Record<string, 1 | -1> =
    sort === 'name' ? { name: 1, _id: 1 } : sort === 'price_asc' ? { _price: 1, _id: 1 } : sort === 'price_desc' ? { _price: -1, _id: 1 } : { createdAt: -1, _id: -1 };

  const pipeline: PipelineStage[] = [
    { $match: { $and: and } },
    { $project: PROJECTION },
    ...(sort.startsWith('price') ? [{ $addFields: { _price: price } }] : []),
    { $facet: { items: [{ $sort: order }, { $skip: (q.page - 1) * q.pageSize }, { $limit: q.pageSize }], total: [{ $count: 'n' }] } },
  ];
  const [out] = await Product.aggregate<{ items: KioskRow[]; total: { n: number }[] }>(pipeline).collation({ locale: 'en', strength: 2 });
  return {
    items: (out?.items ?? []).map((p) => kioskProductDto(p, names.get(String(p.category)) ?? '', showPrices)),
    page: q.page,
    pageSize: q.pageSize,
    total: out?.total[0]?.n ?? 0,
  };
}

/** GET /api/kiosk/facets: filter options from kiosk-visible products only. */
export async function kioskFacets(): Promise<KioskFacets> {
  const showPrices = (await getStoreSettings()).kiosk.showPrices;
  const [names, rows] = await Promise.all([categoryNames(), Product.find(VISIBLE, { category: 1, colour: 1, size: 1, tags: 1, rentable: 1, sellable: 1, rentalPrice: 1, salePrice: 1 }).lean()]);
  const counts = new Map<string, number>();
  for (const p of rows) counts.set(String(p.category), (counts.get(String(p.category)) ?? 0) + 1);
  const distinct = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => typeof x === 'string' && x.trim() !== ''))].sort((a, b) => a.localeCompare(b));
  const prices = rows.flatMap((p) => [...(p.rentable && typeof p.rentalPrice === 'number' ? [p.rentalPrice] : []), ...(p.sellable && typeof p.salePrice === 'number' ? [p.salePrice] : [])]);
  return {
    categories: [...counts]
      .filter(([id]) => names.has(id))
      .map(([id, count]) => ({ id, name: names.get(id)!, count }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    colours: distinct(rows.map((p) => p.colour)),
    sizes: distinct(rows.map((p) => p.size)),
    tags: distinct(rows.flatMap((p) => p.tags ?? [])),
    ...(showPrices && prices.length ? { price: { min: Math.min(...prices), max: Math.max(...prices) } } : {}),
  };
}

/** GET /api/kiosk/featured (D-171): the pieces Admin featured; with none, the newest with a photo. Up to 6. */
export async function kioskFeatured(): Promise<{ items: KioskProductDTO[] }> {
  const showPrices = (await getStoreSettings()).kiosk.showPrices;
  const withPhoto = { ...VISIBLE, 'images.0': { $exists: true } };
  let rows = await Product.find({ ...withPhoto, featured: true }, PROJECTION).sort({ createdAt: -1 }).limit(6).lean<KioskRow[]>();
  if (!rows.length) rows = await Product.find(withPhoto, PROJECTION).sort({ createdAt: -1 }).limit(6).lean<KioskRow[]>();
  const names = await categoryNames();
  return { items: rows.map((p) => kioskProductDto(p, names.get(String(p.category)) ?? '', showPrices)) };
}

async function visibleProduct(id: string): Promise<KioskRow> {
  const p = await Product.findOne({ _id: id, ...VISIBLE }, PROJECTION).lean<KioskRow>();
  if (!p) throw failures.notFound('That item');
  return p;
}

/** GET /api/kiosk/products/[id]: NOT_FOUND when removed, inactive, hidden or out of use. */
export async function kioskProduct(id: string): Promise<{ product: KioskProductDTO }> {
  const [p, settings] = await Promise.all([visibleProduct(id), getStoreSettings()]);
  const category = await Category.findById(p.category, { name: 1 }).lean();
  return { product: kioskProductDto(p, category?.name ?? '', settings.kiosk.showPrices) };
}

/**
 * GET /api/kiosk/products/[id]/availability (D-166): the checkout rule (one unit free on every day
 * of [from, to + buffer]) answered as free, booked or not rentable, and nothing else.
 */
export async function kioskAvailability(id: string, from: IsoDay, to: IsoDay): Promise<KioskAvailability> {
  const today = await storeToday();
  const invalid = (message: string) => new ApiFailure('VALIDATION_FAILED', message, { issues: [{ code: 'custom', path: ['from'], message }] });
  if (from < today) throw invalid('Choose dates from today onwards.');
  if (diffDays(from, to) + 1 > KIOSK_DATE_CHECK_MAX_DAYS) throw invalid(`Choose up to ${KIOSK_DATE_CHECK_MAX_DAYS} days.`);
  if (from > addDays(today, 730)) throw invalid('Choose dates within the next two years.');
  const p = await Product.findOne({ _id: id, ...VISIBLE }, { rentable: 1, usableQty: 1, bufferDays: 1 }).lean();
  if (!p) throw failures.notFound('That item');
  if (!p.rentable) return { from, to, status: 'not_rentable' };
  const free = await freeForDates([{ id, usableQty: p.usableQty, bufferDays: p.bufferDays }], from, to);
  return { from, to, status: free.has(id) ? 'free' : 'booked' };
}

/* ---------- staff exit PIN (D-170) ---------- */

const EXIT_TRIES = 5;
const EXIT_LOCK_MS = 60_000;
const EXIT_FAILS = { name: 'kiosk.exit:fail', limit: EXIT_TRIES, windowSec: 15 * 60 };
const lockId = (subject: string) => `kiosk.exit:lock:${pepperHash(subject)}`;

/**
 * POST /api/kiosk/exit: bcrypt check against the stored hash. Five wrong PINs lock this kiosk (or
 * the previewing Admin) out for 60 seconds from the fifth; a right PIN clears the count. Every try
 * is audited, without the PIN.
 */
export async function verifyExitPin(pin: string, subject: string, audit: Audit): Promise<{ ok: true }> {
  const now = Date.now();
  const lock = await RateLimit.findById(lockId(subject)).lean();
  if (lock && lock.expiresAt.getTime() > now) throw failures.rateLimited(Math.ceil((lock.expiresAt.getTime() - now) / 1000));

  const { kiosk } = await getStoreSettings({ fresh: true });
  if (await verifySecret(kiosk.exitPinHash, pin)) {
    await clear(EXIT_FAILS, subject);
    await audit({ action: 'kiosk.exit', entity: 'kiosk' });
    return { ok: true };
  }
  const r = await hit(EXIT_FAILS, subject);
  await audit({ action: 'kiosk.exit', entity: 'kiosk', outcome: 'failure', meta: { attempt: r.count, pinSet: Boolean(kiosk.exitPinHash) } });
  if (r.count >= EXIT_TRIES) {
    await clear(EXIT_FAILS, subject);
    await RateLimit.updateOne({ _id: lockId(subject) }, { $set: { count: 1, expiresAt: new Date(now + EXIT_LOCK_MS) } }, { upsert: true });
    throw failures.rateLimited(EXIT_LOCK_MS / 1000);
  }
  throw new ApiFailure('INVALID_PIN', kiosk.exitPinHash ? 'That PIN isn’t right.' : 'No exit PIN is set. An admin can set one in Settings › Kiosk.', { attemptsLeft: EXIT_TRIES - r.count });
}
