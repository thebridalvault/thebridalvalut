'use client';

import { useSyncExternalStore } from 'react';

const MINUTE = 60_000;

function subscribe(cb: () => void) {
  const id = window.setInterval(cb, MINUTE);
  return () => window.clearInterval(id);
}

/** Current time to the minute (stable between renders), for "expired?" checks. Null on the server. */
export function useNow(): number | null {
  return useSyncExternalStore(subscribe, () => Math.floor(Date.now() / MINUTE) * MINUTE, () => null);
}
