'use client';

import { useCallback, useSyncExternalStore } from 'react';

const EVENT = 'tbv:stored-flag';

function read(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false; // storage blocked: fall back to the default
  }
}

/**
 * A per-browser boolean preference in localStorage (e.g. a collapsed sidebar).
 * Server render and first paint use `false`, so there is no hydration mismatch.
 */
export function useStoredFlag(key: string): [boolean, (next: boolean) => void] {
  const subscribe = useCallback((cb: () => void) => {
    const onStorage = (e: StorageEvent) => e.key === key && cb();
    window.addEventListener('storage', onStorage);
    window.addEventListener(EVENT, cb);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(EVENT, cb);
    };
  }, [key]);
  const value = useSyncExternalStore(subscribe, () => read(key), () => false);
  const set = useCallback(
    (next: boolean) => {
      try {
        localStorage.setItem(key, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      window.dispatchEvent(new Event(EVENT));
    },
    [key]
  );
  return [value, set];
}
