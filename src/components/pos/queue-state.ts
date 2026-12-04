import { create } from 'zustand';

export { QUEUE_KEY } from '@/lib/query-keys';
export const QUEUE_REFRESH_MS = 10_000;

/** The queue drawer lives on the register (KioskQueue); F9 and the Kiosk lists button open it through this. */
export const useKioskQueueDrawer = create<{ open: boolean; setOpen: (open: boolean) => void }>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
