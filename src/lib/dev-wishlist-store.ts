import { phoneKey } from '@/lib/customer-constants';
import { addDays, toStoreDay } from '@/lib/day';
import { buildSeed, STORE_TZ } from '@/services/mock/fixtures';
import { WISHLIST_CODE_ALPHABET } from '@/validators/booking';
import type { WishlistCreateInput, WishMode } from '@/validators/kiosk';

/*
 * Dev-only shared wishlist store (D-187), mock mode only. Server code: import it only from the
 * route handlers in src/app/api/dev/wishlists. Lives in the dev server's memory, so a
 * kiosk tablet and the POS computer on the same network share lists; a restart clears it. The
 * real backend replaces it with the Wishlist collection (schema-gaps G2). Product details stay in
 * each browser's mock DB: this keeps only ids, modes and notes, like the real document.
 *
 * First come, first served (D-188): lists are ordered by server time and an insertion sequence.
 */

export interface DevWishlist {
  code: string;
  seq: number;
  customerName: string;
  phone: string;
  eventDate?: string;
  createdAt: string;
  expiresAt: string;
  status: 'open' | 'claimed' | 'dismissed' | 'expired';
  items: { productId: string; mode: WishMode; note?: string }[];
  claimedBy?: string;
  claimedAt?: string;
  orderId?: string;
  dismissedBy?: string;
  dismissedAt?: string;
}

export interface DevEarlier {
  code: string;
  customerName: string;
  createdAt: string;
}

export interface DevQueueRow extends DevWishlist {
  position: number;
  sameNumberCount: number;
  contested: { productId: string; earlier: DevEarlier }[];
}

interface Store {
  lists: Map<string, DevWishlist>;
  byKey: Map<string, string>;
  seq: number;
}

const g = globalThis as typeof globalThis & { __tbvDevWishlists?: Store };

/** The demo lists from D-134, now with names and numbers (D-184). */
function seed(store: Store) {
  const now = new Date();
  const db = buildSeed(now);
  const today = toStoreDay(now, STORE_TZ);
  const id = (name: string) => db.products.find((p) => p.name === name)!.id;
  const at = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString();
  const rows: Omit<DevWishlist, 'seq'>[] = [
    {
      // A number already on file: the POS attaches Aditi's customer record.
      code: 'R4TD9P', customerName: 'Aditi Rao', phone: '+91 98201 23456', createdAt: at(-0.6), expiresAt: at(23.4), status: 'open',
      items: [{ productId: id('Champagne Reception Gown'), mode: 'rent' }, { productId: id('Cathedral Veil, Ivory Tulle'), mode: 'rent' }, { productId: id('Zardozi Potli Bag'), mode: 'sale' }],
    },
    {
      // A new number: the POS offers "Add as new customer".
      code: 'K7M2QX', customerName: 'Ananya Iyer', phone: '+91 90040 11223', eventDate: addDays(today, 12), createdAt: at(-0.3), expiresAt: at(23.7), status: 'open',
      items: [
        { productId: id('Ivory Chikankari Lehenga'), mode: 'rent', note: 'For the mehendi. Can the blouse be let out?' },
        { productId: id('Kundan Bridal Necklace Set'), mode: 'rent' },
        { productId: id('Temple Jhumkas, Antique Gold'), mode: 'sale' },
        { productId: id('Emerald Banarasi Lehenga'), mode: 'rent' },
        { productId: id('Peach Organza Lehenga (2023 line)'), mode: 'rent' },
        // Aditi's list (earlier) wants the veil too: the queue warns on this one (D-188).
        { productId: id('Cathedral Veil, Ivory Tulle'), mode: 'rent' },
      ],
    },
    { code: 'EXP4RD', customerName: 'Rhea Kapoor', phone: '+91 99300 11872', createdAt: at(-30), expiresAt: at(-6), status: 'expired', items: [{ productId: id('Maroon Velvet Lehenga'), mode: 'rent' }] },
    {
      code: 'TKN8WS', customerName: 'Mira Desai', phone: '+91 98190 44521', createdAt: at(-3), expiresAt: at(21), status: 'claimed', claimedBy: 'Farhan Qureshi', claimedAt: at(-1.5),
      items: [{ productId: id('Blush Pink Mirror-work Lehenga'), mode: 'rent' }],
    },
  ];
  for (const r of rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) store.lists.set(r.code, { ...r, seq: ++store.seq });
}

function store(): Store {
  if (!g.__tbvDevWishlists) {
    g.__tbvDevWishlists = { lists: new Map(), byKey: new Map(), seq: 0 };
    seed(g.__tbvDevWishlists);
  }
  return g.__tbvDevWishlists;
}

export class DevWishlistError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: Record<string, unknown>
  ) {
    super(message);
  }
}

function expireDue() {
  const now = new Date().toISOString();
  for (const w of store().lists.values()) if (w.status === 'open' && w.expiresAt < now) w.status = 'expired';
}

const byArrival = (a: DevWishlist, b: DevWishlist) => a.createdAt.localeCompare(b.createdAt) || a.seq - b.seq;

function openLists(): DevWishlist[] {
  expireDue();
  return [...store().lists.values()].filter((w) => w.status === 'open').sort(byArrival);
}

/** For each piece of `w`, the earliest open list before it that wants the same piece. */
function earlierFor(w: DevWishlist, open: DevWishlist[]): Map<string, DevEarlier> {
  const out = new Map<string, DevEarlier>();
  for (const other of open) {
    if (other.code === w.code || byArrival(other, w) >= 0) continue;
    for (const i of w.items) {
      if (!out.has(i.productId) && other.items.some((o) => o.productId === i.productId)) {
        out.set(i.productId, { code: other.code, customerName: other.customerName, createdAt: other.createdAt });
      }
    }
  }
  return out;
}

export function queue(): DevQueueRow[] {
  const open = openLists();
  return open.map((w, i) => ({
    ...w,
    position: i + 1,
    sameNumberCount: open.filter((o) => o.code !== w.code && phoneKey(o.phone) === phoneKey(w.phone)).length,
    contested: [...earlierFor(w, open)].map(([productId, earlier]) => ({ productId, earlier })),
  }));
}

function find(raw: string): DevWishlist {
  const code = raw.trim().toUpperCase();
  expireDue();
  const w = store().lists.get(code);
  if (!w) throw new DevWishlistError('WISHLIST_NOT_FOUND', `No wishlist has the code ${code}. Check it with the customer.`, 404);
  if (w.status === 'expired') throw new DevWishlistError('WISHLIST_EXPIRED', `Wishlist ${code} has expired. Ask the customer to make a new one on the kiosk.`, 410);
  return w;
}

export function get(code: string): DevWishlist & { wantedEarlierBy: Record<string, DevEarlier> } {
  const w = find(code);
  const earlier = w.status === 'open' ? earlierFor(w, openLists()) : new Map<string, DevEarlier>();
  return { ...w, wantedEarlierBy: Object.fromEntries(earlier) };
}

function newCode(): string {
  const bytes = new Uint32Array(6);
  for (;;) {
    crypto.getRandomValues(bytes);
    const code = Array.from(bytes, (b) => WISHLIST_CODE_ALPHABET[b % WISHLIST_CODE_ALPHABET.length]).join('');
    if (!store().lists.has(code)) return code;
  }
}

/** Input already validated; the same Idempotency-Key returns the same list. */
export function create(input: WishlistCreateInput, idempotencyKey: string, ttlHours: number): DevWishlist {
  const s = store();
  const known = s.byKey.get(idempotencyKey);
  if (known && s.lists.has(known)) return s.lists.get(known)!;
  const now = Date.now();
  const w: DevWishlist = {
    code: newCode(),
    seq: ++s.seq,
    customerName: input.customerName,
    phone: input.phone,
    ...(input.eventDate ? { eventDate: input.eventDate } : {}),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlHours * 3_600_000).toISOString(),
    status: 'open',
    items: input.items.map((i) => ({ productId: i.productId, mode: i.mode, ...(i.note ? { note: i.note } : {}) })),
  };
  s.lists.set(w.code, w);
  s.byKey.set(idempotencyKey, w.code);
  return w;
}

export function claim(code: string, by: string): { wishlistId: string } {
  const w = find(code);
  // Check and set in one synchronous step: two terminals can't both claim it (E14).
  if (w.status === 'claimed') throw new DevWishlistError('WISHLIST_CLAIMED', `${w.claimedBy} already loaded this wishlist.`, 409, { claimedBy: w.claimedBy, claimedAt: w.claimedAt, ...(w.orderId ? { orderId: w.orderId } : {}) });
  if (w.status === 'dismissed') throw new DevWishlistError('INVALID_TRANSITION', `${w.dismissedBy ?? 'Someone'} took this list off the queue.`, 409, { dismissedBy: w.dismissedBy, dismissedAt: w.dismissedAt });
  w.status = 'claimed';
  w.claimedBy = by;
  w.claimedAt = new Date().toISOString();
  return { wishlistId: `wl-${w.code}` };
}

export function dismiss(code: string, by: string) {
  const w = find(code);
  if (w.status !== 'open') throw new DevWishlistError('INVALID_TRANSITION', w.status === 'claimed' ? `${w.claimedBy} already loaded this wishlist.` : 'This list is no longer waiting.', 409);
  w.status = 'dismissed';
  w.dismissedBy = by;
  w.dismissedAt = new Date().toISOString();
}

/** Back to the seeded lists (the e2e scripts call this first, through the dev reset route). */
export function reset() {
  g.__tbvDevWishlists = undefined;
  store();
}

export function markOrdered(code: string, orderId: string) {
  const w = store().lists.get(code.toUpperCase());
  if (w) w.orderId = orderId;
}
