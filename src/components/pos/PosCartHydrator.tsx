'use client';

import { useEffect } from 'react';
import { usePosCart } from '@/stores/usePosCart';

/**
 * Reads the persisted cart after mount (the store skips hydration so the server render and the
 * first client render match), and re-reads it when another tab on this terminal changes it.
 */
export function PosCartHydrator() {
  useEffect(() => {
    void usePosCart.persist.rehydrate();
    const onStorage = (e: StorageEvent) => {
      if (e.key === usePosCart.persist.getOptions().name) void usePosCart.persist.rehydrate();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  return null;
}
