'use client';

import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { IsoDay } from '@/lib/day';
import type { CartDiscount } from '@/lib/pricing';
import type { CustomerDTO, ProductDTO } from '@/services/types';

/*
 * The POS cart (P-01, D-128). Persisted to localStorage so a refresh, a crash or a power cut
 * keeps the cart, the held carts and the idempotency key of a checkout in flight (E11).
 * Components read it through selectors (usePosCart((s) => s.lines)), never the whole store.
 * Nothing here holds stock: availability is checked live and again at checkout (E1).
 */

export type LineMode = 'sale' | 'rental';

/** What the cart keeps of a product: enough to show and price the line. Fresh data replaces it on load. */
export type CartProduct = Pick<
  ProductDTO,
  'id' | 'name' | 'sku' | 'barcode' | 'tracking' | 'status' | 'usableQty' | 'sellable' | 'rentable' | 'salePrice' | 'rentalPrice' | 'rentalPriceUnit' | 'depositAmount' | 'bufferDays' | 'size' | 'colour'
> & { image?: { url: string; alt: string } };

export interface CartLine {
  id: string;
  product: CartProduct;
  mode: LineMode;
  qty: number;
  startDate: IsoDay | null;
  endDate: IsoDay | null;
}

export interface CartWishlist {
  code: string;
  customerName?: string;
  phone?: string;
  eventDate?: IsoDay;
}

export interface CartContent {
  lines: CartLine[];
  customer: CustomerDTO | null;
  discount: (CartDiscount & { reason?: string }) | null;
  wishlist: CartWishlist | null;
  /** "Closed by" for staff sales (D-207): optional, cleared after each sale, kept on a held cart. */
  salesStaff: CartSalesStaff | null;
}

export interface CartSalesStaff {
  id: string;
  name: string;
}

export interface HeldCart extends CartContent {
  id: string;
  heldAt: string;
  heldBy: string;
}

export type AddResult = { kind: 'added' | 'incremented' | 'duplicate'; lineId: string; mode: LineMode };

interface PosCartState extends CartContent {
  /** Reused by a retried checkout of the same cart; cleared whenever the cart changes (E11, E21). */
  idempotencyKey: string | null;
  /** The line F8 removes and the scan feedback points at. */
  activeLineId: string | null;
  held: HeldCart[];
  recentCustomers: CustomerDTO[];
  /** Mode for products that can be rented or sold: the last one chosen on this terminal (D-129). */
  preferredMode: LineMode;
  /** Scan sounds on this terminal (OQ-24, D-130). */
  soundOn: boolean;
  /** Set after a checkout: the register shows its confirmation until "New sale". A mixed cart makes two orders (D-191). */
  completedOrderIds: string[] | null;

  addProduct: (product: CartProduct, opts?: { mode?: LineMode }) => AddResult;
  refreshProducts: (fresh: CartProduct[]) => void;
  setMode: (lineId: string, mode: LineMode) => void;
  setQty: (lineId: string, qty: number) => void;
  setDates: (lineId: string, start: IsoDay | null, end: IsoDay | null) => void;
  applyDatesToAll: (start: IsoDay, end: IsoDay) => number;
  removeLine: (lineId: string) => { line: CartLine; index: number } | null;
  restoreLine: (line: CartLine, index: number) => void;
  setActiveLine: (lineId: string | null) => void;
  setCustomer: (customer: CustomerDTO | null) => void;
  setDiscount: (discount: PosCartState['discount']) => void;
  setWishlist: (wishlist: CartWishlist | null) => void;
  setSalesStaff: (salesStaff: CartSalesStaff | null) => void;
  clearCart: () => void;
  hold: (heldBy: string) => HeldCart | null;
  resume: (id: string, heldBy: string) => void;
  discardHeld: (id: string) => void;
  ensureIdempotencyKey: () => string;
  /**
   * Clears the lines that were checked out. Anything scanned meanwhile (during the success tick)
   * stays as the start of the next sale, and then there is no confirmation to show.
   */
  completeOrder: (orderIds: string[], submittedLineIds: string[]) => void;
  dismissCompleted: () => void;
  setSoundOn: (on: boolean) => void;
}

const EMPTY: CartContent = { lines: [], customer: null, discount: null, wishlist: null, salesStaff: null };

const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export function toCartProduct(p: ProductDTO): CartProduct {
  return {
    id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, tracking: p.tracking, status: p.status, usableQty: p.usableQty, sellable: p.sellable, rentable: p.rentable,
    salePrice: p.salePrice, rentalPrice: p.rentalPrice, rentalPriceUnit: p.rentalPriceUnit, depositAmount: p.depositAmount, bufferDays: p.bufferDays, size: p.size, colour: p.colour,
    image: p.images[0],
  };
}

/** One physical piece: a second scan of it is a duplicate, not a second unit. */
export const isOneOfAKind = (p: CartProduct) => p.tracking === 'unique';

// Held carts saved before D-207 have no salesStaff.
const content = (s: CartContent): CartContent => ({ lines: s.lines, customer: s.customer, discount: s.discount, wishlist: s.wishlist, salesStaff: s.salesStaff ?? null });

export const usePosCart = create<PosCartState>()(
  persist(
    (set, get) => {
      /** Any change to what's being bought invalidates the idempotency key of an earlier attempt. */
      const change = (patch: Partial<PosCartState>) => set({ ...patch, idempotencyKey: null });

      return {
        ...EMPTY,
        idempotencyKey: null,
        activeLineId: null,
        held: [],
        recentCustomers: [],
        preferredMode: 'rental',
        soundOn: true,
        completedOrderIds: null,

        addProduct(product, opts = {}) {
          const s = get();
          const mode: LineMode = opts.mode ?? (product.rentable && product.sellable ? s.preferredMode : product.rentable ? 'rental' : 'sale');
          const same = s.lines.find((l) => l.product.id === product.id && l.mode === mode);
          if (same && isOneOfAKind(product)) {
            set({ activeLineId: same.id });
            return { kind: 'duplicate', lineId: same.id, mode };
          }
          if (same) {
            change({ lines: s.lines.map((l) => (l === same ? { ...l, qty: l.qty + 1 } : l)), activeLineId: same.id, completedOrderIds: null });
            return { kind: 'incremented', lineId: same.id, mode };
          }
          // A new rental line takes the dates of the latest dated rental line: usually one event (D-129).
          const dated = [...s.lines].reverse().find((l) => l.mode === 'rental' && l.startDate && l.endDate);
          const line: CartLine = { id: uid(), product, mode, qty: 1, startDate: mode === 'rental' ? (dated?.startDate ?? null) : null, endDate: mode === 'rental' ? (dated?.endDate ?? null) : null };
          change({ lines: [...s.lines, line], activeLineId: line.id, completedOrderIds: null });
          return { kind: 'added', lineId: line.id, mode };
        },

        refreshProducts(fresh) {
          const byId = new Map(fresh.map((p) => [p.id, p]));
          const lines = get().lines;
          const next = lines.map((l) => {
            const p = byId.get(l.product.id);
            return p && JSON.stringify(p) !== JSON.stringify(l.product) ? { ...l, product: p } : l;
          });
          if (next.some((l, i) => l !== lines[i])) change({ lines: next });
        },

        setMode(lineId, mode) {
          const s = get();
          const dated = [...s.lines].reverse().find((l) => l.id !== lineId && l.mode === 'rental' && l.startDate && l.endDate);
          change({
            preferredMode: mode,
            activeLineId: lineId,
            lines: s.lines.map((l) =>
              l.id !== lineId || l.mode === mode
                ? l
                : { ...l, mode, startDate: mode === 'rental' ? (l.startDate ?? dated?.startDate ?? null) : null, endDate: mode === 'rental' ? (l.endDate ?? dated?.endDate ?? null) : null }
            ),
          });
        },

        setQty(lineId, qty) {
          change({ lines: get().lines.map((l) => (l.id === lineId ? { ...l, qty: Math.max(1, Math.round(qty)) } : l)), activeLineId: lineId });
        },

        setDates(lineId, startDate, endDate) {
          change({ lines: get().lines.map((l) => (l.id === lineId ? { ...l, startDate, endDate } : l)), activeLineId: lineId });
        },

        applyDatesToAll(startDate, endDate) {
          let n = 0;
          const lines = get().lines.map((l) => {
            if (l.mode !== 'rental') return l;
            n += 1;
            return { ...l, startDate, endDate };
          });
          change({ lines });
          return n;
        },

        removeLine(lineId) {
          const s = get();
          const index = s.lines.findIndex((l) => l.id === lineId);
          if (index < 0) return null;
          const line = s.lines[index]!;
          const lines = s.lines.filter((l) => l.id !== lineId);
          change({ lines, activeLineId: lines[Math.min(index, lines.length - 1)]?.id ?? null });
          return { line, index };
        },

        restoreLine(line, index) {
          const lines = [...get().lines];
          lines.splice(Math.min(index, lines.length), 0, line);
          change({ lines, activeLineId: line.id });
        },

        setActiveLine: (activeLineId) => set({ activeLineId }),

        setCustomer(customer) {
          const recent = get().recentCustomers;
          change({ customer, recentCustomers: customer ? [customer, ...recent.filter((c) => c.id !== customer.id)].slice(0, 6) : recent });
        },

        setDiscount: (discount) => change({ discount }),
        setWishlist: (wishlist) => change({ wishlist }),
        setSalesStaff: (salesStaff) => change({ salesStaff }),
        clearCart: () => change({ ...EMPTY, activeLineId: null }),

        hold(heldBy) {
          const s = get();
          if (!s.lines.length) return null;
          const held: HeldCart = { ...content(s), id: uid(), heldAt: new Date().toISOString(), heldBy };
          change({ ...EMPTY, held: [held, ...s.held], activeLineId: null });
          return held;
        },

        resume(id, heldBy) {
          const s = get();
          const target = s.held.find((h) => h.id === id);
          if (!target) return;
          const rest = s.held.filter((h) => h.id !== id);
          // Swap: whatever is on the counter now is held, not lost.
          const parked: HeldCart[] = s.lines.length ? [{ ...content(s), id: uid(), heldAt: new Date().toISOString(), heldBy }] : [];
          change({ ...content(target), held: [...parked, ...rest], activeLineId: target.lines.at(-1)?.id ?? null, completedOrderIds: null });
        },

        discardHeld: (id) => set({ held: get().held.filter((h) => h.id !== id) }),

        ensureIdempotencyKey() {
          const key = get().idempotencyKey ?? uid();
          set({ idempotencyKey: key });
          return key;
        },

        completeOrder(orderIds, submitted) {
          const done = new Set(submitted);
          const rest = get().lines.filter((l) => !done.has(l.id));
          if (rest.length) set({ lines: rest, customer: null, discount: null, wishlist: null, salesStaff: null, idempotencyKey: null, activeLineId: rest.at(-1)!.id, completedOrderIds: null });
          else set({ ...EMPTY, idempotencyKey: null, activeLineId: null, completedOrderIds: orderIds });
        },
        dismissCompleted: () => set({ completedOrderIds: null }),
        setSoundOn: (soundOn) => set({ soundOn }),
      };
    },
    {
      name: 'tbv-pos-cart',
      // v2: completedOrderId became completedOrderIds (D-191).
      version: 2,
      migrate: (persisted, version) => {
        const s = (persisted ?? {}) as Record<string, unknown>;
        if (version < 2) {
          const { completedOrderId, ...rest } = s;
          return { ...rest, completedOrderIds: typeof completedOrderId === 'string' ? [completedOrderId] : null } as unknown as PosCartState;
        }
        return s as unknown as PosCartState;
      },
      storage: createJSONStorage(() => window.localStorage),
      // Rehydrated after mount (PosCartHydrator), so server and first client render match.
      skipHydration: true,
      partialize: (s) => ({
        lines: s.lines, customer: s.customer, discount: s.discount, wishlist: s.wishlist, salesStaff: s.salesStaff, idempotencyKey: s.idempotencyKey, held: s.held,
        recentCustomers: s.recentCustomers, preferredMode: s.preferredMode, soundOn: s.soundOn, completedOrderIds: s.completedOrderIds,
      }),
    }
  )
);

const subscribeHydration = (cb: () => void) => usePosCart.persist.onFinishHydration(cb);

/** False until the persisted cart has been read (render a skeleton until then). */
export function usePosCartHydrated(): boolean {
  return useSyncExternalStore(subscribeHydration, () => usePosCart.persist.hasHydrated(), () => false);
}

/* ---------- scanner status (transient, shown in the top strip) ---------- */

export type ScannerState = 'off' | 'ready' | 'paused';

interface ScannerStatus {
  state: ScannerState;
  /** Bumped on every scan so the indicator can flash. */
  lastScan: { code: string; tone: 'success' | 'error'; at: number } | null;
  /** A code scanned while the register wasn't listening (the confirmation screen), for the next sale. */
  queued: string | null;
  setState: (state: ScannerState) => void;
  reportScan: (code: string, tone: 'success' | 'error') => void;
  queue: (code: string) => void;
  takeQueued: () => string | null;
}

export const usePosScanner = create<ScannerStatus>()((set, get) => ({
  state: 'off',
  lastScan: null,
  queued: null,
  setState: (state) => set({ state }),
  reportScan: (code, tone) => set({ lastScan: { code, tone, at: Date.now() } }),
  queue: (queued) => set({ queued }),
  takeQueued() {
    const code = get().queued;
    if (code) set({ queued: null });
    return code;
  },
}));
