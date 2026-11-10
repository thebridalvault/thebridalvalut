'use client';

import { useEffect, useState } from 'react';

export interface Lock {
  seconds: number;
}

/**
 * Seconds left on a lock, ticking each second. Pass a new Lock object to restart
 * (e.g. on each RATE_LIMITED response); null means not locked.
 */
export function useCountdown(lock: Lock | null): number {
  const [tick, setTick] = useState<{ lock: Lock; left: number } | null>(null);
  useEffect(() => {
    if (!lock) return;
    const until = Date.now() + lock.seconds * 1000;
    const id = window.setInterval(() => setTick({ lock, left: Math.max(0, Math.ceil((until - Date.now()) / 1000)) }), 1000);
    return () => window.clearInterval(id);
  }, [lock]);
  if (!lock) return 0;
  return tick?.lock === lock ? tick.left : lock.seconds;
}

export function formatCountdown(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}
