'use client';

import { useSyncExternalStore } from 'react';
import { devStateFromLocation } from '@/lib/dev-state';

const noSubscribe = () => () => {};

/** Dev-only ?state= for components inside layouts. null on the server and in production. */
export function useDevLocationState<S extends string>(allowed: readonly S[]): S | null {
  return useSyncExternalStore(
    noSubscribe,
    () => devStateFromLocation(allowed) ?? null,
    () => null
  );
}
