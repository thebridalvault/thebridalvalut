import 'server-only';
import type { ClientSession } from 'mongoose';
import { BLOCKING_STATUSES } from '@/lib/constants';
import { dateToDay, dayToDate, eachDay, type IsoDay } from '@/lib/dates';
import { Booking } from '@/models/Booking';
import { Category } from '@/models/Category';
import { Order } from '@/models/Order';
import { Product } from '@/models/Product';
import { Wishlist } from '@/models/Wishlist';
import type { Paged, ProductBulkResult, ProductDTO, ProductFacets, ProductLabel, ProductStatus } from '@/services/types';
import {
  BARCODE_PATTERN,
  CLEARABLE_PRODUCT_FIELDS,
  productStateSchema,
  type ProductBulkInput,
  type ProductCreateInput,
  type ProductImage,
  type ProductListParams,
  type ProductUpdateInput,
} from '@/validators/product';
import type { Actor } from './actor';
import type { AuditEntry } from './audit';
import { holds } from './authorize';
import { withTransaction } from './db';
import { ApiFailure, failures } from './errors';
import { freeForDates, storeToday } from './product-availability';
import { objectStore } from './storage';
import { PRODUCT_IMAGE_KEY, placeholdersFor } from './uploads';

/*
 * Inventory (api-contract §3 B3). Every write takes validated fields one by one (never a body
 * spread into $set), re-checks the model's own rules on the merged product, and writes its
 * audit rows in the same transaction. `version` guards edits (STALE_VERSION); a change that
 * moves availability (stock, status, buffer, rentable) also bumps `availabilityRev`, the counter
 * the checkout transaction writes, so a concurrent checkout and edit can't both commit (handoff §5).
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;

interface StoredImage {
  key?: string | null;
  url: string;
  alt: string;
  placeholder?: string | null;
}

export interface ProductRow {
  _id: unknown;
  name: string;
  sku: string;
  barcode: string;
  category: unknown;
  description?: string | null;
  tracking: 'unique' | 'quantity';
  stockQty: number;
  usableQty: number;
  status: ProductStatus;
  sellable: boolean;
  rentable: boolean;
  salePrice?: number | null;
  rentalPrice?: number | null;
  rentalPriceUnit: 'per_rental' | 'per_day';
  depositAmount?: number | null;
  costPrice?: number | null;
  bufferDays?: number | null;
  size?: string | null;
  colour?: string | null;
  tags?: string[];
  images?: StoredImage[];
  showOnKiosk?: boolean;
  featured?: boolean;
  version: number;
}

const present = <T>(v: T | null | undefined): v is T => v !== null && v !== undefined;

/** Cost price only with products:read_cost (Admin); everything else is shared with Staff. */
export function productDto(p: ProductRow, withCost: boolean): ProductDTO {
  return {
    id: String(p._id),
    name: p.name,
    sku: p.sku,
    category: String(p.category),
    ...(present(p.description) ? { description: p.description } : {}),
    barcode: p.barcode,
    tracking: p.tracking,
    stockQty: p.stockQty,
    usableQty: p.usableQty,
    status: p.status,
    sellable: p.sellable,
    rentable: p.rentable,
    ...(present(p.salePrice) ? { salePrice: p.salePrice } : {}),
    ...(present(p.rentalPrice) ? { rentalPrice: p.rentalPrice } : {}),
    rentalPriceUnit: p.rentalPriceUnit,
    ...(present(p.depositAmount) ? { depositAmount: p.depositAmount } : {}),
    ...(present(p.bufferDays) ? { bufferDays: p.bufferDays } : {}),
    ...(present(p.size) ? { size: p.size } : {}),
    ...(present(p.colour) ? { colour: p.colour } : {}),
    tags: p.tags ?? [],
    images: (p.images ?? []).map((i) => ({ url: i.url, alt: i.alt })),
    showOnKiosk: Boolean(p.showOnKiosk),
    featured: Boolean(p.featured),
    version: p.version,
    ...(withCost && present(p.costPrice) ? { costPrice: p.costPrice } : {}),
  };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactly = (s: string) => new RegExp(`^${escapeRegex(s)}$`, 'i');
const BY_NAME = { locale: 'en', strength: 2 } as const;
/** The free-dates filter checks candidates in memory; a boutique catalogue is far below this. */
const AVAILABILITY_SCAN_MAX = 5000;

/** GET /api/products: by name; `availableFrom/To` keeps rentable products free for those dates. */
export async function listProducts(q: ProductListParams, actor: Actor): Promise<Paged<ProductDTO>> {
  const filter: Record<string, unknown> = {};
  if (q.ids) filter._id = { $in: q.ids };
  if (q.q) {
    const re = new RegExp(escapeRegex(q.q), 'i');
    filter.$or = [{ name: re }, { sku: re }, { barcode: re }];
  }
  if (q.category) filter.category = q.category;
  if (q.status) filter.status = q.status;
  if (q.mode === 'rent') filter.rentable = true;
  if (q.mode === 'sale') filter.sellable = true;
  if (q.size) filter.size = exactly(q.size);
  if (q.colour) filter.colour = exactly(q.colour);
  const withCost = holds(actor, 'products:read_cost');
  const skip = (q.page - 1) * q.pageSize;

  if (q.availableFrom && q.availableTo) {
    // Only rentable, active products with a usable unit can be free for dates.
    if (q.status && q.status !== 'active') return { items: [], page: q.page, pageSize: q.pageSize, total: 0 };
    Object.assign(filter, { rentable: true, status: 'active', usableQty: { $gte: 1 } });
    const candidates = await Product.find(filter).collation(BY_NAME).sort({ name: 1, _id: 1 }).limit(AVAILABILITY_SCAN_MAX).lean<ProductRow[]>();
    const free = await freeForDates(
      candidates.map((p) => ({ id: String(p._id), usableQty: p.usableQty, bufferDays: p.bufferDays })),
      q.availableFrom,
      q.availableTo
    );
    const rows = candidates.filter((p) => free.has(String(p._id)));
    return { items: rows.slice(skip, skip + q.pageSize).map((p) => productDto(p, withCost)), page: q.page, pageSize: q.pageSize, total: rows.length };
  }

  const [rows, total] = await Promise.all([
    Product.find(filter).collation(BY_NAME).sort({ name: 1, _id: 1 }).skip(skip).limit(q.pageSize).lean<ProductRow[]>(),
    Product.countDocuments(filter),
  ]);
  return { items: rows.map((p) => productDto(p, withCost)), page: q.page, pageSize: q.pageSize, total };
}

export async function getProduct(id: string, actor: Actor) {
  const p = await Product.findById(id).lean<ProductRow>();
  if (!p) throw failures.notFound('That product');
  return { product: productDto(p, holds(actor, 'products:read_cost')) };
}

/** GET /api/products/by-barcode/[code]: scanners send the code as printed; it is compared upper-case. */
export async function productByBarcode(raw: string, actor: Actor) {
  const code = raw.trim().toUpperCase();
  const unknown = () => new ApiFailure('UNKNOWN_BARCODE', `No product has the barcode ${code.slice(0, 64)}.`, { code: code.slice(0, 64) });
  if (!BARCODE_PATTERN.test(code)) throw unknown();
  const p = await Product.findOne({ barcode: code }).lean<ProductRow>();
  if (!p) throw unknown();
  return { product: productDto(p, holds(actor, 'products:read_cost')) };
}

/** GET /api/products/facets (D-101): every size and colour in use, sorted with numbers in order. */
export async function productFacets(): Promise<ProductFacets> {
  const [sizes, colours] = await Promise.all([Product.distinct('size'), Product.distinct('colour')]);
  const tidy = (xs: unknown[]) =>
    [...new Set(xs.filter((x): x is string => typeof x === 'string' && x.trim() !== ''))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return { sizes: tidy(sizes), colours: tidy(colours) };
}

/** GET /api/products/labels?ids= (the B3 prompt): what a label prints, in the order asked. Unknown ids are left out. */
export async function productLabels(ids: string[]): Promise<{ items: ProductLabel[] }> {
  const rows = await Product.find({ _id: { $in: ids } }, { sku: 1, name: 1, barcode: 1, sellable: 1, rentable: 1, salePrice: 1, rentalPrice: 1, rentalPriceUnit: 1 }).lean<ProductRow[]>();
  const byId = new Map(rows.map((p) => [String(p._id), p]));
  const items = ids.flatMap((id) => {
    const p = byId.get(id);
    if (!p) return [];
    return [
      {
        id,
        sku: p.sku,
        name: p.name,
        barcode: p.barcode,
        sellable: p.sellable,
        rentable: p.rentable,
        ...(present(p.salePrice) ? { salePrice: p.salePrice } : {}),
        ...(present(p.rentalPrice) ? { rentalPrice: p.rentalPrice } : {}),
        rentalPriceUnit: p.rentalPriceUnit,
      },
    ];
  });
  return { items };
}

/* ---------- rules shared by the writes ---------- */

async function assertUnique({ sku, barcode }: { sku?: string; barcode?: string }, exceptId?: string, session?: ClientSession) {
  const or = [...(sku ? [{ sku }] : []), ...(barcode ? [{ barcode }] : [])];
  if (!or.length) return;
  const clashes = await Product.find({ $or: or, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }, { name: 1, sku: 1, barcode: 1 })
    .session(session ?? null)
    .lean();
  for (const p of clashes) {
    if (sku && p.sku === sku) throw new ApiFailure('DUPLICATE_SKU', `SKU ${sku} is already used by “${p.name}”.`, { productId: String(p._id), field: 'sku' });
    if (barcode && p.barcode === barcode) throw new ApiFailure('DUPLICATE_BARCODE', `Barcode ${barcode} is already on “${p.name}”.`, { productId: String(p._id), field: 'barcode' });
  }
}

/** A unique index hit that got past assertUnique (two saves at once). */
async function mapDuplicate(e: unknown, input: { sku?: string; barcode?: string }, exceptId?: string): Promise<never> {
  const err = e as { code?: number; keyPattern?: Record<string, unknown> } | null;
  if (err?.code === 11000) {
    await assertUnique(input, exceptId);
    const field = err.keyPattern && 'barcode' in err.keyPattern ? 'barcode' : 'sku';
    throw new ApiFailure(field === 'sku' ? 'DUPLICATE_SKU' : 'DUPLICATE_BARCODE', `That ${field === 'sku' ? 'SKU' : 'barcode'} is already used by another product.`, { field });
  }
  throw e;
}

/**
 * The category must exist. Touching it inside the transaction also makes a concurrent
 * category delete conflict with this write instead of leaving the product pointing nowhere.
 */
async function lockCategory(id: string, session: ClientSession) {
  const r = await Category.updateOne({ _id: id }, { $currentDate: { updatedAt: true } }, { session, timestamps: false });
  if (r.matchedCount !== 1) {
    throw new ApiFailure('VALIDATION_FAILED', 'That category no longer exists. Choose another.', { issues: [{ code: 'custom', path: ['category'], message: 'Choose a category.' }] });
  }
}

/**
 * Photos must be ones this server stored: the product's current images (kept as they are), or
 * new keys under `products/` in the public bucket that exist there. Anything else, such as a
 * blob: URL or a link to another site, is refused (D-288).
 */
async function resolveImages(images: ProductImage[], existing: StoredImage[]): Promise<StoredImage[]> {
  const current = new Map(existing.map((i) => [i.url, i]));
  const store = await objectStore();
  const base = store.publicUrl('');
  const out: StoredImage[] = [];
  const fresh: string[] = [];
  const seen = new Set<string>();
  for (const [i, img] of images.entries()) {
    const refuse = (reason: string) =>
      new ApiFailure('UPLOAD_INVALID', 'One of the photos didn’t upload. Remove it and add it again.', { reason, issues: [{ code: 'custom', path: ['images', i, 'url'], message: 'That image didn’t upload. Remove it and try again.' }] });
    if (seen.has(img.url)) throw refuse('duplicate');
    seen.add(img.url);
    const kept = current.get(img.url);
    if (kept) {
      out.push({ key: kept.key, url: kept.url, alt: img.alt, placeholder: kept.placeholder });
      continue;
    }
    const key = img.url.startsWith(base) ? img.url.slice(base.length) : '';
    if (!PRODUCT_IMAGE_KEY.test(key)) throw refuse('foreign');
    if (!(await store.head('public', key))) throw refuse('missing');
    fresh.push(key);
    out.push({ key, url: img.url, alt: img.alt });
  }
  const placeholders = await placeholdersFor(fresh);
  return out.map((img, i) => ({ ...img, ...(img.key && placeholders.has(img.key) ? { placeholder: placeholders.get(img.key) } : {}), isPrimary: i === 0 }));
}

interface WindowRow {
  _id: unknown;
  name?: string;
  lines: { productId: unknown; qty: number; blockedFrom: Date; blockedUntil: Date }[];
}

/** Blocking bookings with a line for this product whose stored window reaches today or later. */
async function futureBookings(productIds: unknown[], today: IsoDay, session?: ClientSession): Promise<WindowRow[]> {
  return Booking.find(
    { status: { $in: [...BLOCKING_STATUSES] }, lines: { $elemMatch: { productId: { $in: productIds }, blockedUntil: { $gte: dayToDate(today) } } } },
    { lines: 1 }
  )
    .session(session ?? null)
    .lean<WindowRow[]>();
}

/** E19: taking a product out of use while bookings still hold it needs an explicit yes. */
async function assertNoFutureBookings(products: { _id: unknown; name: string }[], today: IsoDay, session: ClientSession) {
  if (!products.length) return;
  const rows = await futureBookings(
    products.map((p) => p._id),
    today,
    session
  );
  const held = products
    .map((p) => ({ id: String(p._id), name: p.name, bookingCount: rows.filter((b) => b.lines.some((l) => String(l.productId) === String(p._id) && dateToDay(l.blockedUntil) >= today)).length }))
    .filter((p) => p.bookingCount > 0);
  if (held.length) {
    const what = held.length === 1 ? `“${held[0]!.name}” has` : `${held.length} products have`;
    throw new ApiFailure('PRODUCTS_HAVE_BOOKINGS', `${what} upcoming bookings. They stay valid, but no new bookings can be made.`, { products: held });
  }
}

/**
 * Never double-book: usable stock can't drop below the units booked on any day from today
 * (D-107). Judged on the stored windows: an overdue item still out is a late
 * return (E3), not a reason to refuse an edit.
 */
async function assertStockCoversBookings(productId: string, nextUsable: number, today: IsoDay, session: ClientSession) {
  const rows = await futureBookings([productId], today, session);
  const lines = rows.flatMap((b) => b.lines.filter((l) => String(l.productId) === productId).map((l) => ({ qty: l.qty, from: dateToDay(l.blockedFrom), until: dateToDay(l.blockedUntil) })));
  if (!lines.length) return;
  const last = lines.reduce((m, l) => (l.until > m ? l.until : m), today);
  let max = 0;
  let worst = today;
  for (const day of eachDay(today, last)) {
    const used = lines.reduce((n, l) => (l.from <= day && l.until >= day ? n + l.qty : n), 0);
    if (used > max) [max, worst] = [used, day];
  }
  if (nextUsable < max) {
    throw new ApiFailure('STOCK_BELOW_BOOKED', `${max} ${max === 1 ? 'unit is' : 'units are'} already booked on ${worst}. Keep the stock at ${max} or more.`, { maxBooked: max, day: worst });
  }
}

const usableFor = (status: ProductStatus, stockQty: number) => (status === 'active' ? stockQty : 0);

/** The model's own rules, with the form's wording, on the product as it would be saved. */
function assertConsistent(state: Record<string, unknown>) {
  const r = productStateSchema.safeParse(state);
  if (!r.success) throw new ApiFailure('VALIDATION_FAILED', r.error.issues[0]?.message ?? 'Check the details and try again.', { issues: r.error.issues });
}

/* ---------- audit ---------- */

const STATUS_ACTION: Record<ProductStatus, string> = { active: 'product.activate', archived: 'product.archive', out_of_service: 'product.out_of_service', lost: 'product.lost' };

/** Field groups audited with before and after values (permissions.md §5 + the B3 prompt). */
const AUDITED_GROUPS = {
  'product.price': ['salePrice', 'rentalPrice', 'rentalPriceUnit', 'costPrice'],
  'product.deposit': ['depositAmount'],
  'product.stock': ['stockQty'],
  'product.buffer': ['bufferDays'],
} as const;
const GROUPED = new Set<string>(Object.values(AUDITED_GROUPS).flat());
const TRACKED = ['name', 'sku', 'barcode', 'category', 'description', 'tracking', 'sellable', 'rentable', 'size', 'colour', 'tags', 'images', 'showOnKiosk', 'featured', ...GROUPED] as const;

const norm = (v: unknown) => (v === undefined || v === null ? null : Array.isArray(v) ? JSON.stringify(v) : String(v));

/** The audit rows for one product change: price, deposit, stock and buffer with values; status with the reason; other fields by name. */
function changeAudits(id: string, before: Record<string, unknown>, after: Record<string, unknown>, reason?: string): AuditEntry[] {
  const rows: AuditEntry[] = [];
  for (const [action, fields] of Object.entries(AUDITED_GROUPS)) {
    const changed = fields.filter((f) => norm(before[f]) !== norm(after[f]));
    if (changed.length) rows.push({ action, entity: 'product', entityId: id, before: Object.fromEntries(changed.map((f) => [f, before[f] ?? null])), after: Object.fromEntries(changed.map((f) => [f, after[f] ?? null])) });
  }
  if (before.status !== after.status) {
    rows.push({ action: STATUS_ACTION[after.status as ProductStatus], entity: 'product', entityId: id, before: { status: before.status }, after: { status: after.status }, ...(reason ? { reason } : {}) });
  }
  const other = TRACKED.filter((f) => !GROUPED.has(f) && norm(before[f]) !== norm(after[f]));
  if (other.length) rows.push({ action: 'product.update', entity: 'product', entityId: id, meta: { fields: other } });
  return rows;
}

/** A plain snapshot of the audited fields. */
function snapshot(p: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { status: p.status };
  for (const f of TRACKED) out[f] = f === 'category' ? String(p[f]) : f === 'images' ? ((p[f] as StoredImage[] | undefined) ?? []).map((i) => i.url) : p[f];
  return out;
}

/* ---------- writes ---------- */

/** POST /api/products */
export async function createProduct(input: ProductCreateInput, actor: Actor, audit: Audit) {
  await assertUnique(input);
  const images = await resolveImages(input.images, []);
  try {
    return await withTransaction(async (session) => {
      await lockCategory(input.category, session);
      const [created] = await Product.create(
        [
          {
            name: input.name,
            sku: input.sku,
            barcode: input.barcode,
            category: input.category,
            description: input.description,
            tracking: input.tracking,
            stockQty: input.stockQty,
            usableQty: input.stockQty,
            sellable: input.sellable,
            rentable: input.rentable,
            salePrice: input.salePrice,
            rentalPrice: input.rentalPrice,
            rentalPriceUnit: input.rentalPriceUnit,
            depositAmount: input.depositAmount,
            costPrice: input.costPrice,
            bufferDays: input.bufferDays,
            size: input.size,
            colour: input.colour,
            tags: input.tags ?? [],
            images,
            showOnKiosk: input.showOnKiosk,
            featured: input.featured ?? false,
            status: 'active',
            version: 1,
          },
        ],
        { session }
      );
      const p = created!.toObject() as unknown as ProductRow;
      const s = snapshot(p as unknown as Record<string, unknown>);
      await audit(
        {
          action: 'product.create',
          entity: 'product',
          entityId: String(p._id),
          after: { name: s.name, sku: s.sku, barcode: s.barcode, salePrice: s.salePrice ?? null, rentalPrice: s.rentalPrice ?? null, depositAmount: s.depositAmount ?? null, costPrice: s.costPrice ?? null, stockQty: s.stockQty, bufferDays: s.bufferDays ?? null },
        },
        { session }
      );
      return { product: productDto(p, holds(actor, 'products:read_cost')) };
    });
  } catch (e) {
    return mapDuplicate(e, input);
  }
}

/** Keys a PATCH may carry when the actor only holds products:set_out_of_service. */
const OUT_OF_SERVICE_KEYS = new Set(['version', 'status', 'reason', 'confirmFutureBookings']);

/** True when this PATCH is the Staff "out of service" change and nothing more. */
export function isOutOfServiceOnly(body: ProductUpdateInput): boolean {
  const keys = Object.entries(body)
    .filter(([, v]) => v !== undefined)
    .map(([k]) => k);
  return body.status === 'out_of_service' && keys.every((k) => OUT_OF_SERVICE_KEYS.has(k));
}

const EDITABLE = [
  'name',
  'sku',
  'barcode',
  'category',
  'description',
  'tracking',
  'stockQty',
  'sellable',
  'rentable',
  'salePrice',
  'rentalPrice',
  'rentalPriceUnit',
  'depositAmount',
  'costPrice',
  'bufferDays',
  'size',
  'colour',
  'tags',
  'showOnKiosk',
  'featured',
] as const satisfies readonly (keyof ProductUpdateInput)[];

/** PATCH /api/products/[id] */
export async function updateProduct(id: string, input: ProductUpdateInput, actor: Actor, audit: Audit) {
  if (input.status === 'out_of_service' && !input.reason) {
    throw new ApiFailure('VALIDATION_FAILED', 'Say why the item is out of service.', { issues: [{ code: 'custom', path: ['reason'], message: 'Say why the item is out of service.' }] });
  }
  const unique = { sku: input.sku ?? undefined, barcode: input.barcode ?? undefined };
  try {
    return await withTransaction(async (session) => {
      const doc = await Product.findById(id).session(session);
      if (!doc) throw failures.notFound('That product');
      if (doc.version !== input.version) throw new ApiFailure('STALE_VERSION', 'Someone else changed this product while you were editing.', { current: doc.version });
      const before = snapshot(doc.toObject() as unknown as Record<string, unknown>);

      await assertUnique(unique, id, session);
      if (input.category !== undefined && input.category !== String(doc.category)) await lockCategory(input.category, session);

      // Copy validated fields one by one; null clears an optional field.
      const next: Record<string, unknown> = { ...(doc.toObject() as unknown as Record<string, unknown>), category: String(doc.category) };
      for (const k of EDITABLE) {
        const v = input[k];
        if (v === undefined) continue;
        if (v === null && (CLEARABLE_PRODUCT_FIELDS as readonly string[]).includes(k)) next[k] = undefined;
        else if (v !== null) next[k] = v;
      }
      const images = input.images !== undefined ? await resolveImages(input.images, (doc.images ?? []) as StoredImage[]) : undefined;
      assertConsistent({ ...next, images: undefined });

      const today = await storeToday();
      const nextStatus = input.status ?? doc.status;
      if (nextStatus !== 'active' && doc.status === 'active' && !input.confirmFutureBookings) await assertNoFutureBookings([{ _id: doc._id, name: doc.name }], today, session);
      const nextStock = next.stockQty as number;
      if (nextStatus === 'active') await assertStockCoversBookings(id, nextStock, today, session);

      for (const k of EDITABLE) if (input[k] !== undefined) doc.set(k, next[k]);
      if (images) doc.set('images', images);
      doc.status = nextStatus;
      doc.usableQty = usableFor(nextStatus, nextStock);
      doc.version += 1;
      const moved = before.status !== nextStatus || before.stockQty !== nextStock || before.rentable !== doc.rentable || norm(before.bufferDays) !== norm(doc.bufferDays);
      if (moved) doc.availabilityRev = (doc.availabilityRev ?? 0) + 1;
      await doc.save({ session });

      const after = doc.toObject() as unknown as ProductRow;
      for (const row of changeAudits(id, before, snapshot(after as unknown as Record<string, unknown>), input.reason)) await audit(row, { session });
      return { product: productDto(after, holds(actor, 'products:read_cost')) };
    });
  } catch (e) {
    return mapDuplicate(e, unique, id);
  }
}

/** POST /api/products/bulk (D-100): activate, deactivate (archive) or move to a category. */
export async function bulkProducts({ ids, action, category, confirmFutureBookings }: ProductBulkInput, audit: Audit): Promise<ProductBulkResult> {
  return withTransaction(async (session) => {
    if (action === 'set_category') {
      const r = await Category.updateOne({ _id: category }, { $currentDate: { updatedAt: true } }, { session, timestamps: false });
      if (r.matchedCount !== 1) throw failures.notFound('That category');
    }
    const targets = await Product.find({ _id: { $in: ids } }, { name: 1, status: 1, category: 1, stockQty: 1, version: 1 }).session(session).lean();
    const skipped: ProductBulkResult['skipped'] = [];
    const change: typeof targets = [];
    for (const p of targets) {
      const ref = { id: String(p._id), name: p.name };
      if (action === 'activate' && p.status === 'active') skipped.push({ ...ref, reason: 'Already active' });
      else if (action === 'deactivate' && p.status !== 'active') skipped.push({ ...ref, reason: 'Already inactive or out of service' });
      else if (action === 'set_category' && String(p.category) === category) skipped.push({ ...ref, reason: 'Already in that category' });
      else change.push(p);
    }
    if (action === 'deactivate' && !confirmFutureBookings) await assertNoFutureBookings(change, await storeToday(), session);

    for (const p of change) {
      if (action === 'set_category') {
        await Product.updateOne({ _id: p._id }, { $set: { category }, $inc: { version: 1 } }, { session });
        await audit({ action: 'product.update', entity: 'product', entityId: String(p._id), before: { category: String(p.category) }, after: { category }, meta: { fields: ['category'], bulk: true } }, { session });
        continue;
      }
      const status: ProductStatus = action === 'activate' ? 'active' : 'archived';
      await Product.updateOne({ _id: p._id }, { $set: { status, usableQty: usableFor(status, p.stockQty) }, $inc: { version: 1, availabilityRev: 1 } }, { session });
      await audit({ action: STATUS_ACTION[status], entity: 'product', entityId: String(p._id), before: { status: p.status }, after: { status }, meta: { bulk: true } }, { session });
    }
    return { updated: change.length, skipped };
  });
}

/**
 * DELETE /api/products/[id] (the B3 prompt; no screen yet). Archives by default (the
 * contract's "deactivate"). `hard` removes the row, only when no order, booking or wishlist
 * has ever named it, and then its stored photos (D-286).
 */
export async function deleteProduct(id: string, opts: { hard: boolean; confirmFutureBookings: boolean }, actor: Actor, audit: Audit) {
  if (!opts.hard) {
    return withTransaction(async (session) => {
      const p = await Product.findById(id, { name: 1, status: 1, version: 1 }).session(session).lean();
      if (!p) throw failures.notFound('That product');
      if (p.status === 'archived') return { product: (await getProduct(id, actor)).product };
      if (p.status === 'active' && !opts.confirmFutureBookings) await assertNoFutureBookings([p], await storeToday(), session);
      await Product.updateOne({ _id: id }, { $set: { status: 'archived', usableQty: 0 }, $inc: { version: 1, availabilityRev: 1 } }, { session });
      await audit({ action: 'product.archive', entity: 'product', entityId: id, before: { status: p.status }, after: { status: 'archived' } }, { session });
      const after = await Product.findById(id).session(session).lean<ProductRow>();
      return { product: productDto(after!, holds(actor, 'products:read_cost')) };
    });
  }

  const removed = await withTransaction(async (session) => {
    const p = await Product.findById(id).session(session).lean<ProductRow>();
    if (!p) throw failures.notFound('That product');
    const [bookingCount, orderCount, wishlistCount] = await Promise.all([
      Booking.countDocuments({ 'lines.productId': id }).session(session),
      Order.countDocuments({ 'saleLines.productId': id }).session(session),
      Wishlist.countDocuments({ 'items.productId': id }).session(session),
    ]);
    if (bookingCount + orderCount + wishlistCount > 0) {
      throw new ApiFailure('PRODUCT_IN_USE', `“${p.name}” is on past orders, bookings or wishlists, so it can only be archived.`, { bookingCount, orderCount, wishlistCount });
    }
    await Product.deleteOne({ _id: id }, { session });
    await audit({ action: 'product.delete', entity: 'product', entityId: id, before: snapshot(p as unknown as Record<string, unknown>) }, { session });
    return p;
  });
  // After the commit: the photos are ours alone (random keys); a failed delete only leaves an orphan.
  const store = await objectStore();
  await Promise.all((removed.images ?? []).filter((i) => i.key && PRODUCT_IMAGE_KEY.test(i.key)).map((i) => store.delete('public', i.key!).catch(() => undefined)));
  return null;
}
