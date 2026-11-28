'use client';

import { useEffect, useEffectEvent } from 'react';
import { isDialogOpen } from '@/components/ui/dialog-state';

/*
 * Keyboard-wedge scanner capture (P-01, D-133, D-211). A scanner "types" the code very fast and
 * ends with Enter; a person types slowly. So: keys arriving under SCAN_GAP_MS apart, at least
 * SCAN_MIN_LENGTH of them, then Enter soon after = a scan. Anything else is typing.
 * Times are KeyboardEvent.timeStamp (when the key arrived, not when a handler ran), so a render
 * that blocks the page mid-scan delays the handlers, not the keys, and the burst stays whole.
 * Tune SCAN_GAP_MS for slow Bluetooth scanners.
 */
export const SCAN_GAP_MS = 40;
export const SCAN_MIN_LENGTH = 4;

export interface ScanHit {
  /** The scanned code, trimmed. */
  code: string;
  /** Text that was in the field before the burst began (kept as search text). */
  before: string;
}

export interface ScanBurst {
  /** A printable key at `at` (event timeStamp). `before` = the field's text before this key. */
  key(ch: string, at: number, before?: string): void;
  /** Enter at `at`: the scan, or null when the keys were a person typing. Starts a new burst either way. */
  enter(at: number): ScanHit | null;
}

/** The burst detector on its own (pure, no DOM): ScanField feeds it its keys. */
export function createScanBurst(): ScanBurst {
  let chars = '';
  let last = 0;
  let before = '';
  return {
    key(ch, at, textBefore = '') {
      if (at - last > SCAN_GAP_MS) {
        chars = ch;
        before = textBefore;
      } else chars += ch;
      last = at;
    },
    enter(at) {
      const hit = chars.length >= SCAN_MIN_LENGTH && at - last <= SCAN_GAP_MS * 3 ? { code: chars.trim(), before } : null;
      chars = '';
      last = 0;
      before = '';
      return hit;
    },
  };
}

/**
 * Scans anywhere on the page with no field focused (the POS confirmation screen, D-137): a burst
 * + Enter calls `onScan` and the Enter goes no further. Typing, shortcuts and open dialogs are
 * left alone.
 */
export function useScanCapture(onScan: (code: string) => void, { enabled = true }: { enabled?: boolean } = {}) {
  const handle = useEffectEvent(onScan);
  useEffect(() => {
    if (!enabled) return;
    const burst = createScanBurst();
    const onKeyDown = (e: KeyboardEvent) => {
      if (isDialogOpen()) return;
      if (e.key === 'Enter') {
        const hit = burst.enter(e.timeStamp);
        if (hit) {
          e.preventDefault();
          e.stopPropagation();
          handle(hit.code);
        }
        return;
      }
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      burst.key(e.key, e.timeStamp);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [enabled]);
}
