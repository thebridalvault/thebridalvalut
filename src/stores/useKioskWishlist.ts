'use client';

import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { IsoDay } from '@/lib/day';
import type { KioskImage, KioskProductDTO, WishlistCreated } from '@/services/types';
import { WISHLIST_MAX_ITEMS, type WishMode } from '@/lib/kiosk-constants';

/*
 * The customer's wishlist on the kiosk (K-05, D-17). Session scoped: kept in sessionStorage so a
 * reload of the tablet doesn't lose it, and cleared by the idle reset (E23) or "Done". Nothing
 * reaches the server until "Send to staff". Components read it through selectors only.
 */

/** What the list keeps of a product: enough to draw the row while offline. */
export type WishProduct = Pick<KioskProductDTO, 'id' | 'name' | 'categoryName' | 'rentable' | 'sellable' | 'salePrice' | 'rentalPrice' | 'rentalPriceUnit'> & { image?: KioskImage };

export interface WishItem {
  product: WishProduct;
  /** Rent or buy, the customer's choice (D-185). */
  mode: WishMode;
  note: string;
}

/** A piece offered both ways needs the customer to choose; otherwise its only mode. */
export const needsModeChoice = (p: Pick<KioskProductDTO, 'rentable' | 'sellable'>) => p.rentable && p.sellable;
export const onlyMode = (p: Pick<KioskProductDTO, 'rentable' | 'sellable'>): WishMode => (p.rentable ? 'rent' : 'sale');

export interface SentWishlist extends WishlistCreated {
  count: number;
}

interface KioskWishlistState {
  items: WishItem[];
  eventDate: IsoDay | null;
  /** D-184: required before sending. */
  customerName: string;
  phone: string;
  /** The last list sent, for the handoff screen (K-06). */
  sent: SentWishlist | null;
  /** Adds (in `mode`, or the piece's only mode) or removes. Returns true when the product is now on the list. */
  toggle: (product: KioskProductDTO, mode?: WishMode) => boolean;
  remove: (productId: string) => void;
  setMode: (productId: string, mode: WishMode) => void;
  setNote: (productId: string, note: string) => void;
  setEventDate: (day: IsoDay | null) => void;
  setCustomerName: (name: string) => void;
  setPhone: (phone: string) => void;
  /** After "Send to staff": the list is handed over, so it empties and the code is kept. */
  markSent: (result: WishlistCreated) => void;
  /** Idle reset and "Done": forget everything. */
  reset: () => void;
}

const snapshot = (p: KioskProductDTO): WishProduct => ({
  id: p.id,
  name: p.name,
  categoryName: p.categoryName,
  rentable: p.rentable,
  sellable: p.sellable,
  salePrice: p.salePrice,
  rentalPrice: p.rentalPrice,
  rentalPriceUnit: p.rentalPriceUnit,
  image: p.images[0],
});

const EMPTY = { items: [], eventDate: null, customerName: '', phone: '', sent: null } satisfies Pick<KioskWishlistState, 'items' | 'eventDate' | 'customerName' | 'phone' | 'sent'>;

export const useKioskWishlist = create<KioskWishlistState>()(
  persist(
    (set, get) => ({
      ...EMPTY,
      toggle: (product, mode) => {
        const on = get().items.some((i) => i.product.id === product.id);
        if (on) {
          set((s) => ({ items: s.items.filter((i) => i.product.id !== product.id) }));
          return false;
        }
        if (get().items.length >= WISHLIST_MAX_ITEMS) return false;
        set((s) => ({ items: [...s.items, { product: snapshot(product), mode: mode ?? onlyMode(product), note: '' }] }));
        return true;
      },
      remove: (productId) => set((s) => ({ items: s.items.filter((i) => i.product.id !== productId) })),
      setMode: (productId, mode) => set((s) => ({ items: s.items.map((i) => (i.product.id === productId ? { ...i, mode } : i)) })),
      setNote: (productId, note) => set((s) => ({ items: s.items.map((i) => (i.product.id === productId ? { ...i, note } : i)) })),
      setEventDate: (eventDate) => set({ eventDate }),
      setCustomerName: (customerName) => set({ customerName }),
      setPhone: (phone) => set({ phone }),
      markSent: (result) => set((s) => ({ ...EMPTY, sent: { ...result, count: s.items.length } })),
      reset: () => set(EMPTY),
    }),
    {
      name: 'tbv-kiosk-wishlist',
      storage: createJSONStorage(() => window.sessionStorage),
      // v2 (D-184, D-185) added per-item mode and the customer's details; an older session starts empty.
      version: 2,
      migrate: () => EMPTY,
      // Hydrated after mount (KioskSession) so the server render and the first client render match.
      skipHydration: true,
      partialize: ({ items, eventDate, customerName, phone, sent }) => ({ items, eventDate, customerName, phone, sent }),
    }
  )
);

/** Is this product on the list? */
export const useIsWished = (productId: string) => useKioskWishlist((s) => s.items.some((i) => i.product.id === productId));

const subscribeHydration = (cb: () => void) => useKioskWishlist.persist.onFinishHydration(cb);

/** False until the session's list has been read. */
export function useKioskWishlistHydrated() {
  return useSyncExternalStore(subscribeHydration, () => useKioskWishlist.persist.hasHydrated(), () => false);
}
