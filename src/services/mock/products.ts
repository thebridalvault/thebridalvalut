import { BLOCKING_STATUSES } from '@/lib/booking-status';
import { addDays, eachDay } from '@/lib/day';
import {
  CLEARABLE_PRODUCT_FIELDS,
  PRODUCT_IMAGE_MAX_BYTES,
  PRODUCT_IMAGE_TYPES,
  availabilityQuerySchema,
  productBulkSchema,
  productCreateSchema,
  productUpdateSchema,
} from '@/validators/product';
import type { z } from 'zod';
import { ApiError } from '../errors';
import type { ProductsService } from '../products';
import type { AvailabilityWindow, ProductDTO } from '../types';
import { effectiveWindow, freeByDay } from './availability';
import { currentActor, matches, mockDb, nextId, notFound, requireAdmin } from './db';
import { clone, isScenario, paginate, simulate } from './scenario';

function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ApiError('VALIDATION_FAILED', parsed.error.issues[0]!.message, 400, { issues: parsed.error.issues });
  return parsed.data;
}

/** Cost price is Admin-only (api-contract §1). */
async function toDTO(p: ProductDTO): Promise<ProductDTO> {
  const actor = await currentActor();
  const { costPrice, ...rest } = p;
  return clone(actor.role === 'admin' && costPrice !== undefined ? { ...rest, costPrice } : rest);
}

function find(id: string) {
  const p = mockDb().products.find((x) => x.id === id);
  if (!p) throw notFound('product');
  return p;
}

const bufferOf = (p: ProductDTO) => p.bufferDays ?? mockDb().settings.rental.defaultBufferDays;

/** SKU and barcode are unique across every product, archived ones included (D-99). */
function assertUnique({ sku, barcode }: { sku?: string; barcode?: string }, exceptId?: string) {
  for (const p of mockDb().products) {
    if (p.id === exceptId) continue;
    if (sku && p.sku === sku) throw new ApiError('DUPLICATE_SKU', `SKU ${sku} is already used by “${p.name}”.`, 409, { productId: p.id, field: 'sku' });
    if (barcode && p.barcode === barcode) throw new ApiError('DUPLICATE_BARCODE', `Barcode ${barcode} is already on “${p.name}”.`, 409, { productId: p.id, field: 'barcode' });
  }
}

/** Blocking bookings that still hold this product today or later (E19). */
function futureBookingCount(productId: string) {
  const { bookings, today } = mockDb();
  return bookings.filter(
    (b) => BLOCKING_STATUSES.includes(b.status) && b.lines.some((l) => l.productId === productId && effectiveWindow(l, b.status, today).blockedUntil >= today)
  ).length;
}

function assertNoFutureBookings(products: ProductDTO[]) {
  const held = products.map((p) => ({ id: p.id, name: p.name, bookingCount: futureBookingCount(p.id) })).filter((p) => p.bookingCount > 0);
  if (held.length) {
    const what = held.length === 1 ? `“${held[0]!.name}” has` : `${held.length} products have`;
    throw new ApiError('PRODUCTS_HAVE_BOOKINGS', `${what} upcoming bookings. They stay valid, but no new bookings can be made.`, 409, { products: held });
  }
}

/**
 * Never double-book: stock can't drop below the units booked on any day from today (D-107).
 * Judged on the stored windows, like the checkout check; an overdue item still out is a
 * late-return collision (E3), not a reason to refuse an edit.
 */
function assertStockCoversBookings(p: ProductDTO, nextUsable: number) {
  const { bookings, today } = mockDb();
  const lines = bookings.filter((b) => BLOCKING_STATUSES.includes(b.status)).flatMap((b) => b.lines.filter((l) => l.productId === p.id && l.blockedUntil >= today));
  let max = 0;
  let worst = today;
  const last = lines.reduce((m, l) => (l.blockedUntil > m ? l.blockedUntil : m), today);
  for (const day of eachDay(today, last)) {
    const used = lines.reduce((n, l) => (l.blockedFrom <= day && l.blockedUntil >= day ? n + l.qty : n), 0);
    if (used > max) [max, worst] = [used, day];
  }
  if (nextUsable < max) {
    throw new ApiError('STOCK_BELOW_BOOKED', `${max} ${max === 1 ? 'unit is' : 'units are'} already booked on ${worst}. Keep the stock at ${max} or more.`, 409, { maxBooked: max, day: worst });
  }
}

const usableFor = (status: ProductDTO['status'], stockQty: number) => (status === 'active' ? stockQty : 0);

function isFreeFor(p: ProductDTO, from: string, to: string) {
  const { bookings, today } = mockDb();
  if (!p.rentable || p.status !== 'active' || p.usableQty < 1) return false;
  // The request blocks [from, to + buffer], so every one of those days needs a free unit.
  const free = freeByDay(p.id, p.usableQty, bookings, from, addDays(to, bufferOf(p)), today);
  return Object.values(free).every((n) => n >= 1);
}

/* Mock uploads report progress in steps; the bytes never leave the browser (blob: URL). */
function fakeUpload(file: File, onProgress?: (f: number) => void, signal?: AbortSignal) {
  const total = isScenario('slow') ? 4000 : 500 + Math.min(1500, file.size / 4000);
  return new Promise<void>((resolve, reject) => {
    let done = 0;
    const tick = window.setInterval(() => {
      done = Math.min(1, done + 0.1);
      onProgress?.(done);
      if (done >= 1) {
        window.clearInterval(tick);
        resolve();
      }
    }, total / 10);
    signal?.addEventListener(
      'abort',
      () => {
        window.clearInterval(tick);
        reject(new ApiError('ABORTED', 'Upload cancelled.'));
      },
      { once: true }
    );
  });
}

export const mockProducts: ProductsService = {
  async list({ q, category, mode, status, size, colour, availableFrom, availableTo, ids, page, pageSize } = {}) {
    await simulate();
    const idSet = ids ? new Set(ids.split(',')) : null;
    const eq = (a: string | undefined, b: string | undefined) => !b || a?.toLowerCase() === b.toLowerCase();
    const rows = mockDb()
      .products.filter(
        (p) =>
          (!idSet || idSet.has(p.id)) &&
          matches(q, p.name, p.sku, p.barcode) &&
          (!category || p.category === category) &&
          (!mode || (mode === 'rent' ? p.rentable : p.sellable)) &&
          (!status || p.status === status) &&
          eq(p.size, size) &&
          eq(p.colour, colour) &&
          (!availableFrom || !availableTo || isFreeFor(p, availableFrom, availableTo))
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    const paged = paginate(rows, page, pageSize);
    return { ...paged, items: await Promise.all(paged.items.map(toDTO)) };
  },

  async get(id) {
    await simulate();
    return { product: await toDTO(find(id)) };
  },

  async create(input) {
    await simulate();
    await requireAdmin();
    const data = parse(productCreateSchema, input);
    if (isScenario('conflict')) throw new ApiError('DUPLICATE_BARCODE', `Barcode ${data.barcode} is already on “Ruby Zardozi Bridal Lehenga”.`, 409, { productId: mockDb().products[0]!.id, field: 'barcode' });
    assertUnique(data);
    const product: ProductDTO = { ...data, id: nextId(3), usableQty: data.stockQty, status: 'active', version: 1 };
    mockDb().products.push(product);
    return { product: await toDTO(product) };
  },

  async update(id, input) {
    await simulate();
    await requireAdmin();
    const product = find(id);
    const { version, status, reason, confirmFutureBookings, ...data } = parse(productUpdateSchema, input);
    if (isScenario('conflict') || version !== product.version) {
      throw new ApiError('STALE_VERSION', 'Someone else changed this product while you were editing.', 409, { current: product.version });
    }
    if (status === 'out_of_service' && !reason) throw new ApiError('VALIDATION_FAILED', 'Say why the item is out of service.', 400, { issues: [{ path: ['reason'], message: 'Say why the item is out of service.' }] });
    assertUnique(data, id);
    const nextStatus = status ?? product.status;
    if (nextStatus !== 'active' && product.status === 'active' && !confirmFutureBookings) assertNoFutureBookings([product]);
    const nextStock = data.stockQty ?? product.stockQty;
    if (nextStatus === 'active') assertStockCoversBookings(product, nextStock);
    Object.assign(product, data, { status: nextStatus, usableQty: usableFor(nextStatus, nextStock), version: product.version + 1 });
    // null clears an optional field.
    for (const k of CLEARABLE_PRODUCT_FIELDS) if (data[k] === null) delete product[k];
    return { product: await toDTO(product) };
  },

  async bulk(input) {
    await simulate();
    await requireAdmin();
    const { ids, action, category, confirmFutureBookings } = parse(productBulkSchema, input);
    const db = mockDb();
    if (action === 'set_category' && !db.categories.some((c) => c.id === category)) throw notFound('category');
    const targets = ids.map((id) => db.products.find((p) => p.id === id)).filter((p): p is ProductDTO => Boolean(p));
    const skipped: { id: string; name: string; reason: string }[] = [];
    const change: ProductDTO[] = [];
    for (const p of targets) {
      if (action === 'activate' && p.status === 'active') skipped.push({ id: p.id, name: p.name, reason: 'Already active' });
      else if (action === 'deactivate' && p.status !== 'active') skipped.push({ id: p.id, name: p.name, reason: 'Already inactive or out of service' });
      else if (action === 'set_category' && p.category === category) skipped.push({ id: p.id, name: p.name, reason: 'Already in that category' });
      else change.push(p);
    }
    if (action === 'deactivate' && !confirmFutureBookings) assertNoFutureBookings(change);
    for (const p of change) {
      if (action === 'set_category') p.category = category!;
      else {
        p.status = action === 'activate' ? 'active' : 'archived';
        p.usableQty = usableFor(p.status, p.stockQty);
      }
      p.version += 1;
    }
    return { updated: change.length, skipped };
  },

  async byBarcode(code) {
    await simulate();
    const needle = code.trim().toUpperCase();
    const p = mockDb().products.find((x) => x.barcode === needle);
    if (!p) throw new ApiError('UNKNOWN_BARCODE', `No product has the barcode ${needle}.`, 404, { code: needle });
    return { product: await toDTO(p) };
  },

  async facets() {
    await simulate();
    const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const ps = mockDb().products;
    return { sizes: uniq(ps.map((p) => p.size)), colours: uniq(ps.map((p) => p.colour)) };
  },

  async availability(id, range) {
    await simulate();
    const { from, to } = parse(availabilityQuerySchema, range);
    const p = find(id);
    const db = mockDb();
    const windows: AvailabilityWindow[] = [];
    for (const b of db.bookings) {
      if (!BLOCKING_STATUSES.includes(b.status)) continue;
      const customer = db.customers.find((c) => c.id === b.customerId);
      for (const l of b.lines) {
        if (l.productId !== id) continue;
        const w = effectiveWindow(l, b.status, db.today);
        // Overlap with the requested range: the same rule as the double-booking check.
        if (!(w.blockedFrom <= to && w.blockedUntil >= from)) continue;
        windows.push({
          bookingId: b.id,
          bookingNumber: b.bookingNumber,
          customerName: customer?.name ?? 'Unknown customer',
          status: b.status,
          qty: l.qty,
          startDate: l.startDate,
          endDate: l.endDate,
          blockedFrom: w.blockedFrom,
          blockedUntil: w.blockedUntil,
          bufferDays: l.bufferDays,
        });
      }
    }
    windows.sort((a, b) => a.blockedFrom.localeCompare(b.blockedFrom));
    return { from, to, today: db.today, stockQty: p.stockQty, usableQty: p.usableQty, windows, freeByDay: freeByDay(id, p.usableQty, db.bookings, from, to, db.today) };
  },

  async uploadImage(file, { onProgress, signal } = {}) {
    await simulate();
    await requireAdmin();
    if (!(PRODUCT_IMAGE_TYPES as readonly string[]).includes(file.type)) throw new ApiError('VALIDATION_FAILED', 'Use a JPG, PNG or WebP photo.', 400);
    if (file.size > PRODUCT_IMAGE_MAX_BYTES) throw new ApiError('VALIDATION_FAILED', 'Use a photo of 5 MB or less.', 400);
    await fakeUpload(file, onProgress, signal);
    return { image: { url: URL.createObjectURL(file) } };
  },
};
