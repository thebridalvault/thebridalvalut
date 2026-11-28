import { create } from 'zustand';

/** Cache key of the POS kiosk queue (D-186). Refreshed every 10 s and after every open or dismiss. */
export const QUEUE_KEY = 'wishlists:queue';
export const QUEUE_REFRESH_MS = 10_000;

/** The queue drawer lives on the register (KioskQueue); F9 and the Kiosk lists button open it through this. */
export const useKioskQueueDrawer = create<{ open: boolean; setOpen: (open: boolean) => void }>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
