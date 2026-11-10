'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { toStoreDay, type IsoDay } from '@/lib/day';

/**
 * Store-local today (D-27) that rolls over at midnight. Null on the server and until
 * the store timezone is known, so render stays pure.
 */
export function useStoreToday(timeZone: string | undefined): IsoDay | null {
  const subscribe = useCallback((cb: () => void) => {
    const id = window.setInterval(cb, 60_000);
    return () => window.clearInterval(id);
  }, []);
  return useSyncExternalStore(
    subscribe,
    () => (timeZone ? toStoreDay(new Date(), timeZone) : null),
    () => null
  );
}
