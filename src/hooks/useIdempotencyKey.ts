'use client';

import { useCallback, useRef } from 'react';

const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

/**
 * One Idempotency-Key per attempt at a money action (api-contract §1, E21): retries of the same
 * attempt reuse it, so a double tap or a retry after a timeout never records twice. Call
 * `reset()` after a success or when the inputs change, so the next attempt is a new one.
 */
export function useIdempotencyKey() {
  const key = useRef<string | null>(null);
  const get = useCallback(() => (key.current ??= uid()), []);
  const reset = useCallback(() => {
    key.current = null;
  }, []);
  return { get, reset };
}
