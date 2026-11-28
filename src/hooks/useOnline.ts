'use client';

import { useSyncExternalStore } from 'react';
import { isApiError } from '@/services/errors';
import { health } from '@/services/health';

/*
 * Connectivity = the browser is online and the server answers
 * GET /api/health (G-14): a dead server or database reads as offline, so money actions disable
 * themselves (E11). Polls every 30 s while the tab is visible, and at once on reconnect or focus.
 */

const POLL_MS = 30_000;
const listeners = new Set<() => void>();
let serverUp = true;
let timer: ReturnType<typeof setInterval> | undefined;

function setServerUp(up: boolean) {
  if (up === serverUp) return;
  serverUp = up;
  listeners.forEach((l) => l());
}

async function probe() {
  if (!navigator.onLine || document.visibilityState === 'hidden') return;
  try {
    await health.check();
    setServerUp(true);
  } catch (e) {
    // NETWORK and 5xx mean unreachable; anything else (a 4xx) still means the server answered.
    setServerUp(!(isApiError(e) && (e.code === 'NETWORK' || e.status >= 500)));
  }
}

function onVisible() {
  if (document.visibilityState === 'visible') void probe();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  if (listeners.size === 1) {
    window.addEventListener('online', probe);
    document.addEventListener('visibilitychange', onVisible);
    timer = setInterval(probe, POLL_MS);
    void probe();
  }
  return () => {
    listeners.delete(cb);
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
    if (listeners.size === 0) {
      window.removeEventListener('online', probe);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    }
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, () => navigator.onLine && serverUp, () => true);
}
