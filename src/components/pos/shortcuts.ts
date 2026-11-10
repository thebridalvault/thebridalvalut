'use client';

import { useEffect, useRef } from 'react';

/*
 * POS keyboard map (OQ-27, D-132). Function keys only, so a scanner's burst of letters and
 * digits can never trigger one. The shell listens and broadcasts an action; the register
 * screen handles it. F5 (reload) and F11/F12 stay with the browser.
 */
export type PosAction = 'help' | 'search' | 'customer' | 'checkout' | 'discount' | 'hold' | 'remove-line' | 'cancel-sale' | 'wishlist';

export interface Shortcut {
  /** KeyboardEvent.key */
  key: string;
  shift?: boolean;
  action: PosAction | 'back';
  /** As printed on the key caps, e.g. "Shift F8". */
  keys: string;
  label: string;
  /** Shown in the footer strip (the rest are in the F1 sheet). */
  footer?: boolean;
}

export const POS_SHORTCUTS: Shortcut[] = [
  { key: 'F1', action: 'help', keys: 'F1', label: 'All shortcuts', footer: true },
  { key: 'F2', action: 'search', keys: 'F2', label: 'Search', footer: true },
  { key: 'F3', action: 'customer', keys: 'F3', label: 'Customer', footer: true },
  { key: 'F4', action: 'checkout', keys: 'F4', label: 'Checkout', footer: true },
  { key: 'F6', action: 'discount', keys: 'F6', label: 'Discount', footer: true },
  { key: 'F7', action: 'hold', keys: 'F7', label: 'Hold cart', footer: true },
  { key: 'F8', action: 'remove-line', keys: 'F8', label: 'Remove line', footer: true },
  { key: 'F8', shift: true, action: 'cancel-sale', keys: 'Shift F8', label: 'Cancel sale (clear cart)' },
  { key: 'F9', action: 'wishlist', keys: 'F9', label: 'Kiosk lists (queue)' },
  { key: 'Escape', action: 'back', keys: 'Esc', label: 'Close or back to scan', footer: true },
];

export const POS_ACTION_EVENT = 'pos:action';

export function shortcutFor(e: KeyboardEvent): Shortcut | undefined {
  if (e.ctrlKey || e.metaKey || e.altKey) return undefined;
  return POS_SHORTCUTS.find((s) => s.key === e.key && !!s.shift === e.shiftKey);
}

export function dispatchPosAction(action: PosAction) {
  window.dispatchEvent(new CustomEvent<PosAction>(POS_ACTION_EVENT, { detail: action }));
}

/** Runs `handlers[action]` when the shell broadcasts it. Handlers may change every render. */
export function usePosActions(handlers: Partial<Record<PosAction, () => void>>) {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });
  useEffect(() => {
    const on = (e: Event) => ref.current[(e as CustomEvent<PosAction>).detail]?.();
    window.addEventListener(POS_ACTION_EVENT, on);
    return () => window.removeEventListener(POS_ACTION_EVENT, on);
  }, []);
}
