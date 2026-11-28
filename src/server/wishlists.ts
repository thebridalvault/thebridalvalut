import 'server-only';
import { randomInt } from 'node:crypto';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { dayToDate, dateToDay, toStoreDay } from '@/lib/dates';
import { Product } from '@/models/Product';
import { User } from '@/models/User';
import { Wishlist } from '@/models/Wishlist';
import type { KioskImage, ProductDTO, WishlistCreated, WishlistDTO, WishlistEarlier, WishlistItem, WishlistQueueEntry } from '@/services/types';
import { WISHLIST_CODE_ALPHABET } from '@/validators/booking';
import type { WishlistCreateInput, WishMode } from '@/validators/kiosk';
import type { Actor } from './actor';
import type { AuditEntry } from './audit';
import { holds } from './authorize';
import { nextSeq } from './counters';
import { decrypt, encrypt } from './crypto';
import { maskPhone, phoneIndexOf } from './customer-pii';
import { ApiFailure, failures } from './errors';
import { productDto, type ProductRow } from './products';
import { enforce, peek } from './rate-limit';
import { log } from './log';
import { getStoreSettings } from './settings';

/*
 * Kiosk wishlists (api-contract §3 B6, D-17, D-184–D-188). The kiosk creates a list and gets a
 * 6-character code (no 0, O, 1, I or L) valid for `wishlistTtlHours` (2 h by default, the B6
 * prompt); staff open it at the POS. The phone is sealed (`wishlist:<id>:phone`) with the
 * customers' blind index beside it. Expiry is lazy: an open list past `expiresAt` is treated, and
 * then stored, as expired. A code lookup that misses counts toward a per-user limit (anti-guessing)
 * and every lookup is audited, without the code.
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;

/** Lookups that miss: 30 per staff member per 15 minutes, then RATE_LIMITED. */
export const LOOKUP_MISSES = { name: 'wishlists.lookup:miss', limit: 30, windowSec: 15 * 60 };
const PURGE_AFTER_MS = 30 * 86_400_000;

const VISIBLE = { status: 'active', showOnKiosk: true, usableQty: { $gte: 1 } } as const;
export const phoneContext = (id: string) => `wishlist:${id}:phone`;

interface WishlistRow {
  _id: Types.ObjectId;
  code: string;
  seq: number;
  items: { productId: Types.ObjectId; mode: WishMode; note?: string | null }[];
  customerName: string;
  phoneEnc?: string | null;
  phoneIndex?: string | null;
  eventDate?: Date | null;
  status: WishlistDTO['status'];
  claimedBy?: Types.ObjectId | null;
  claimedAt?: Date | null;
  orderId?: Types.ObjectId | null;
  dismissedBy?: Types.ObjectId | null;
  dismissedAt?: Date | null;
  expiresAt: Date;
  createdAt: Date;
}

function openPhone(w: WishlistRow): string {
  if (!w.phoneEnc) return '';
  try {
    return decrypt(w.phoneEnc, phoneContext(String(w._id)));
  } catch {
    log('error', 'pii.decrypt_failed', { entity: 'wishlist', wishlistId: String(w._id) });
    return '';
  }
}

const isExpired = (w: Pick<WishlistRow, 'status' | 'expiresAt'>, now: Date) => w.status === 'expired' || (w.status === 'open' && w.expiresAt <= now);

function dto(w: WishlistRow, phone: string, now: Date): WishlistDTO {
  return {
    code: w.code,
    customerName: w.customerName,
    phone,
    ...(w.eventDate ? { eventDate: dateToDay(w.eventDate) } : {}),
    createdAt: w.createdAt.toISOString(),
    expiresAt: w.expiresAt.toISOString(),
    status: isExpired(w, now) ? 'expired' : w.status,
  };
}

const byArrival = (a: WishlistRow, b: WishlistRow) => a.createdAt.getTime() - b.createdAt.getTime() || a.seq - b.seq;

/* ---------- kiosk: POST /api/kiosk/wishlists ---------- */

function newCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) code += WISHLIST_CODE_ALPHABET[randomInt(WISHLIST_CODE_ALPHABET.length)];
  return code;
}

/**
 * Checks every item is still on the kiosk and offered the way the customer chose (D-185), then
 * stores the list with a code no other open list holds. apiRoute replays the same Idempotency-Key
 * per device; the (deviceId, createdKey) unique index is the backstop.
 */
export async function createWishlist(input: WishlistCreateInput, deviceId: string, idempotencyKey: string): Promise<WishlistCreated> {
  const settings = await getStoreSettings();
  const now = new Date();
  const today = toStoreDay(now, settings.timezone);
  if (input.eventDate && input.eventDate < today) {
    throw new ApiFailure('VALIDATION_FAILED', 'The event date has already passed. Choose another.', { issues: [{ code: 'custom', path: ['eventDate'], message: 'The event date has already passed.' }] });
  }
  const ids = input.items.map((i) => i.productId);
  const rows = await Product.find({ _id: { $in: ids }, ...VISIBLE }, { rentable: 1, sellable: 1 }).lean();
  const ok = new Map(rows.map((p) => [String(p._id), p]));
  const gone = input.items.filter((i) => {
    const p = ok.get(i.productId);
    return !p || (i.mode === 'rent' ? !p.rentable : !p.sellable);
  });
  if (gone.length) {
    throw new ApiFailure('VALIDATION_FAILED', gone.length === 1 ? 'One item is no longer available.' : `${gone.length} items are no longer available.`, {
      unavailableProductIds: gone.map((i) => i.productId),
    });
  }

  const id = new mongoose.Types.ObjectId();
  const expiresAt = new Date(now.getTime() + settings.wishlistTtlHours * 3_600_000);
  const seq = await nextSeq('wishlist');
  const doc = {
    _id: id,
    seq,
    items: input.items.map((i) => ({ productId: i.productId, mode: i.mode, ...(i.note ? { note: i.note } : {}), addedAt: now })),
    customerName: input.customerName,
    phoneEnc: encrypt(input.phone, phoneContext(String(id))),
    phoneIndex: phoneIndexOf(input.phone),
    ...(input.eventDate ? { eventDate: dayToDate(input.eventDate) } : {}),
    deviceId,
    createdKey: idempotencyKey,
    status: 'open',
    expiresAt,
    purgeAt: new Date(expiresAt.getTime() + PURGE_AFTER_MS),
  };
  for (let attempt = 0; ; attempt++) {
    const code = newCode();
    try {
      await Wishlist.create([{ ...doc, code }]);
      return { code, qrPayload: `TBV-WL:${code}`, expiresAt: expiresAt.toISOString() };
    } catch (e) {
      // Another open list holds this code: draw again (31^6 codes, so this is rare).
      const dup = (e as { code?: number; keyPattern?: Record<string, unknown> }).code === 11000 && 'code' in ((e as { keyPattern?: object }).keyPattern ?? {});
      if (!dup || attempt >= 9) throw e;
    }
  }
}

/* ---------- staff: the queue, lookup, claim, dismiss ---------- */

const FIELDS = { code: 1, seq: 1, items: 1, customerName: 1, phoneEnc: 1, phoneIndex: 1, eventDate: 1, status: 1, claimedBy: 1, claimedAt: 1, orderId: 1, dismissedBy: 1, dismissedAt: 1, expiresAt: 1, createdAt: 1 } as const;

/** Open lists that ran out become expired (the queue's read is the sweep). */
async function expireDue(now: Date) {
  await Wishlist.updateMany({ status: 'open', expiresAt: { $lte: now } }, { $set: { status: 'expired' } });
}

async function openLists(now: Date): Promise<WishlistRow[]> {
  const rows = await Wishlist.find({ status: 'open', expiresAt: { $gt: now } }, FIELDS).sort({ createdAt: 1, seq: 1 }).limit(200).lean<WishlistRow[]>();
  return rows.sort(byArrival);
}

/** For each piece of `w`, the earliest open list before it that wants the same piece (D-188). */
function earlierFor(w: WishlistRow, open: WishlistRow[]): Map<string, WishlistEarlier> {
  const out = new Map<string, WishlistEarlier>();
  for (const other of open) {
    if (other._id.equals(w._id) || byArrival(other, w) >= 0) continue;
    for (const i of w.items) {
      const pid = String(i.productId);
      if (!out.has(pid) && other.items.some((o) => String(o.productId) === pid)) out.set(pid, { code: other.code, customerName: other.customerName, createdAt: other.createdAt.toISOString() });
    }
  }
  return out;
}

interface ThumbRow {
  _id: unknown;
  name: string;
  images?: { url: string; alt: string; placeholder?: string | null; isPrimary?: boolean | null }[];
}

const thumbOf = (p: ThumbRow | undefined): KioskImage | null => {
  const img = p?.images?.find((i) => i.isPrimary) ?? p?.images?.[0];
  return img ? { url: img.url, alt: img.alt, ...(img.placeholder ? { placeholder: img.placeholder } : {}) } : null;
};

/**
 * GET /api/wishlists?status=open (D-186, D-188): open lists, first sent first. The phone is
 * masked here (the queue polls every few seconds); opening a list returns it in full, audited.
 */
export async function wishlistQueue(): Promise<{ items: WishlistQueueEntry[] }> {
  const now = new Date();
  await expireDue(now);
  const open = await openLists(now);
  const ids = [...new Set(open.flatMap((w) => w.items.map((i) => String(i.productId))))];
  const products = new Map((await Product.find({ _id: { $in: ids } }, { name: 1, images: 1 }).lean<ThumbRow[]>()).map((p) => [String(p._id), p]));
  return {
    items: open.map((w, i) => {
      const phone = openPhone(w);
      return {
        code: w.code,
        position: i + 1,
        customerName: w.customerName,
        phone: phone ? maskPhone(phone) : '',
        createdAt: w.createdAt.toISOString(),
        expiresAt: w.expiresAt.toISOString(),
        ...(w.eventDate ? { eventDate: dateToDay(w.eventDate) } : {}),
        itemCount: w.items.length,
        thumbs: w.items
          .map((it) => thumbOf(products.get(String(it.productId))))
          .filter((t): t is KioskImage => t !== null)
          .slice(0, 3),
        sameNumberCount: w.phoneIndex ? open.filter((o) => !o._id.equals(w._id) && o.phoneIndex === w.phoneIndex).length : 0,
        contested: [...earlierFor(w, open)].map(([productId, earlier]) => ({ productId, productName: products.get(productId)?.name ?? 'A piece', earlier })),
      };
    }),
  };
}

/** The newest list with this code (codes are unique only while open). */
const findByCode = (code: string) => Wishlist.findOne({ code }, FIELDS).sort({ createdAt: -1 }).lean<WishlistRow>();

const notFound = (code: string) => new ApiFailure('WISHLIST_NOT_FOUND', `No wishlist has the code ${code}. Check it with the customer.`);
const expired = (code: string) => new ApiFailure('WISHLIST_EXPIRED', `Wishlist ${code} has expired. Ask the customer to make a new one on the kiosk.`);

async function markExpired(w: WishlistRow) {
  if (w.status === 'open') await Wishlist.updateOne({ _id: w._id, status: 'open' }, { $set: { status: 'expired' } });
}

/** Shown greyed out when it can't be added (E12): inactive, nothing left, or not offered that way any more. */
function itemState(p: ProductDTO, mode: WishMode): { available: boolean; reason?: string } {
  if (p.status === 'out_of_service') return { available: false, reason: 'Out of service' };
  if (p.status !== 'active') return { available: false, reason: 'No longer stocked' };
  if (p.usableQty < 1) return { available: false, reason: 'Sold out' };
  if (mode === 'rent' && !p.rentable) return { available: false, reason: 'No longer for rent' };
  if (mode === 'sale' && !p.sellable) return { available: false, reason: 'No longer for sale' };
  return { available: true };
}

/**
 * GET /api/wishlists/[code]. Throttled on misses per staff member (a guessed code), audited
 * either way (`wishlist.lookup`; the row names the list, never the code typed).
 */
export async function getWishlist(code: string, actor: Actor, audit: Audit): Promise<{ wishlist: WishlistDTO; items: WishlistItem[] }> {
  const subject = actor.type === 'user' ? actor.id : 'unknown';
  const gate = await peek(LOOKUP_MISSES, subject);
  if (!gate.allowed) throw failures.rateLimited(gate.retryAfterSec);

  const now = new Date();
  const w = await findByCode(code);
  if (!w) {
    await audit({ action: 'wishlist.lookup', entity: 'wishlist', outcome: 'failure', meta: { reason: 'not_found' } });
    await enforce(LOOKUP_MISSES, subject);
    throw notFound(code);
  }
  if (isExpired(w, now)) {
    await markExpired(w);
    await audit({ action: 'wishlist.lookup', entity: 'wishlist', entityId: String(w._id), outcome: 'failure', meta: { reason: 'expired' } });
    throw expired(code);
  }

  const ids = w.items.map((i) => i.productId);
  const rows = await Product.find({ _id: { $in: ids } }).lean<ProductRow[]>();
  const withCost = holds(actor, 'products:read_cost');
  const byId = new Map(rows.map((p) => [String(p._id), productDto(p, withCost)]));
  const earlier = w.status === 'open' ? earlierFor(w, await openLists(now)) : new Map<string, WishlistEarlier>();
  const items: WishlistItem[] = w.items.flatMap(({ productId, mode, note }) => {
    const product = byId.get(String(productId));
    if (!product) return [];
    const before = earlier.get(String(productId));
    return [{ product, mode, ...itemState(product, mode), ...(note ? { note } : {}), ...(before ? { wantedEarlierBy: before } : {}) }];
  });
  await audit({ action: 'wishlist.lookup', entity: 'wishlist', entityId: String(w._id), meta: { status: w.status } });
  return { wishlist: dto(w, openPhone(w), now), items };
}

async function nameOf(id: Types.ObjectId | null | undefined): Promise<string> {
  if (!id) return 'Someone';
  const u = await User.findById(id, { name: 1 }).lean();
  return u?.name ?? 'Someone';
}

/** Why a list that isn't open can't be claimed or dismissed. */
async function notOpen(w: WishlistRow, action: 'claim' | 'dismiss', now: Date): Promise<ApiFailure> {
  if (isExpired(w, now)) {
    await markExpired(w);
    return expired(w.code);
  }
  if (w.status === 'claimed') {
    const by = await nameOf(w.claimedBy);
    if (action === 'claim') {
      return new ApiFailure('WISHLIST_CLAIMED', `${by} already loaded this wishlist.`, { claimedBy: by, claimedAt: w.claimedAt?.toISOString(), ...(w.orderId ? { orderId: String(w.orderId) } : {}) });
    }
    return new ApiFailure('INVALID_TRANSITION', `${by} already loaded this wishlist.`, { from: 'claimed', action });
  }
  const by = await nameOf(w.dismissedBy);
  return new ApiFailure('INVALID_TRANSITION', action === 'claim' ? `${by} took this list off the queue.` : 'This list is no longer waiting.', {
    from: w.status,
    action,
    ...(w.status === 'dismissed' ? { dismissedBy: by, dismissedAt: w.dismissedAt?.toISOString() } : {}),
  });
}

/**
 * POST /api/wishlists/[code]/claim: one conditional update `open → claimed`, so two tills can't
 * both take a list. The person who already holds it (no order yet) can open it again (D-326).
 */
export async function claimWishlist(code: string, userId: string, audit: Audit): Promise<{ wishlistId: string }> {
  const now = new Date();
  const w = await findByCode(code);
  if (!w) throw notFound(code);
  const won = await Wishlist.findOneAndUpdate(
    { _id: w._id, status: 'open', expiresAt: { $gt: now } },
    { $set: { status: 'claimed', claimedBy: userId, claimedAt: now } },
    { returnDocument: 'after', projection: { _id: 1 } }
  ).lean();
  if (won) {
    await audit({ action: 'wishlist.claim', entity: 'wishlist', entityId: String(w._id) }, { critical: true });
    return { wishlistId: String(w._id) };
  }
  const current = (await Wishlist.findById(w._id, FIELDS).lean<WishlistRow>())!;
  if (current.status === 'claimed' && String(current.claimedBy) === userId && !current.orderId && !isExpired(current, now)) return { wishlistId: String(w._id) };
  throw await notOpen(current, 'claim', now);
}

/** POST /api/wishlists/[code]/dismiss: `open → dismissed` (the customer left). */
export async function dismissWishlist(code: string, userId: string, audit: Audit): Promise<null> {
  const now = new Date();
  const w = await findByCode(code);
  if (!w) throw notFound(code);
  const r = await Wishlist.updateOne({ _id: w._id, status: 'open', expiresAt: { $gt: now } }, { $set: { status: 'dismissed', dismissedBy: userId, dismissedAt: now } });
  if (r.modifiedCount === 1) {
    await audit({ action: 'wishlist.dismiss', entity: 'wishlist', entityId: String(w._id) }, { critical: true });
    return null;
  }
  throw await notOpen((await Wishlist.findById(w._id, FIELDS).lean<WishlistRow>())!, 'dismiss', now);
}
