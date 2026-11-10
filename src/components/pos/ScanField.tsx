'use client';

import { forwardRef, useEffect, useId, useImperativeHandle, useRef, type KeyboardEvent } from 'react';
import { AnimatePresence, motion, useAnimationControls } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, Loader2, ScanBarcode, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { overlay, shake } from '@/lib/motion';
import { controlBase, focusRing } from '@/components/ui/styles';
import { usePosScanner } from '@/stores/usePosCart';

/*
 * The register's one field for the scanner and for search (P-01, D-133). A keyboard-wedge
 * scanner "types" the code very fast and ends with Enter; a person types slowly. So:
 *   - keys arriving under SCAN_GAP_MS apart, at least SCAN_MIN_LENGTH of them, then Enter = a scan
 *   - anything else is search text, and Enter picks the best match
 * With nothing focused (or a button focused), printable keys are routed in here, so a scan
 * works without clicking first. Other text fields (customer search, forms) and open dialogs
 * are never touched: typing there stays there.
 */
export const SCAN_GAP_MS = 40;
export const SCAN_MIN_LENGTH = 4;

export interface ScanFieldStatus {
  tone: 'success' | 'error' | 'info';
  message: string;
}

export interface ScanFieldProps {
  value: string;
  onValueChange: (value: string) => void;
  /** A scanner burst ended with Enter. The search text typed before it is kept. */
  onScan: (code: string) => void;
  /** Enter on typed text. */
  onSubmitText: (text: string) => void;
  /** ArrowDown: move into the results. */
  onArrowDown?: () => void;
  status?: ScanFieldStatus | null;
  loading?: boolean;
  /** Bumped by the caller to shake once (an unknown barcode). */
  errorTick?: number;
}

const statusIcon = { success: CheckCircle2, error: AlertCircle, info: Info } as const;
const statusClass = { success: 'text-success-text', error: 'text-danger-text', info: 'text-fg-secondary' } as const;

const dialogOpen = () => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;

/** Text-entry elements belong to the person typing in them. */
function isEditable(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file', 'image'].includes(el.type);
  return el.getAttribute('role') === 'combobox' || el.getAttribute('role') === 'spinbutton';
}

/** Sets an input's value the way typing does, so React's onChange runs. */
function setNativeValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

export const ScanField = forwardRef<HTMLInputElement, ScanFieldProps>(function ScanField(
  { value, onValueChange, onScan, onSubmitText, onArrowDown, status, loading, errorTick = 0 },
  ref
) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => input.current as HTMLInputElement);
  const controls = useAnimationControls();
  const setScanner = usePosScanner((s) => s.setState);
  // The current burst: its keys, when the last one came, and the text that was there before it.
  const burst = useRef({ chars: '', last: 0, before: '' });

  useEffect(() => {
    if (errorTick) void controls.start(shake);
  }, [errorTick, controls]);

  function track(ch: string, before: string) {
    const now = performance.now();
    const b = burst.current;
    if (now - b.last > SCAN_GAP_MS) burst.current = { chars: ch, last: now, before };
    else burst.current = { ...b, chars: b.chars + ch, last: now };
  }

  /* Global capture, scanner status and refocus. */
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const focusField = () => {
      if (!dialogOpen() && document.activeElement !== el) el.focus({ preventScroll: true });
    };
    const refreshState = () => {
      const active = document.activeElement;
      setScanner(dialogOpen() || (active !== el && isEditable(active)) ? 'paused' : 'ready');
    };

    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      const target = document.activeElement;
      if (target === el || isEditable(target) || dialogOpen()) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.key === ' ') return;
      // A stray key (a scan starting, or someone typing a name) goes into this field.
      e.preventDefault();
      track(e.key, el.value);
      setNativeValue(el, el.value + e.key);
      el.focus({ preventScroll: true });
    };

    // Dialogs mount in portals on <body>; when the last one closes, take focus back.
    let hadDialog = dialogOpen();
    const observer = new MutationObserver(() => {
      const has = dialogOpen();
      if (hadDialog && !has) window.setTimeout(focusField, 0);
      hadDialog = has;
      refreshState();
    });
    observer.observe(document.body, { childList: true });
    // Focus lost to the page (a removed line's button, a click on empty space): come back here.
    const onFocusOut = () =>
      window.setTimeout(() => {
        if (!document.activeElement || document.activeElement === document.body) focusField();
        refreshState();
      }, 0);
    const onFocusIn = () => refreshState();

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('focusin', onFocusIn);
    if (!document.activeElement || document.activeElement === document.body) focusField();
    refreshState();
    return () => {
      observer.disconnect();
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('focusin', onFocusIn);
      setScanner('off');
    };
  }, [setScanner]);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      const b = burst.current;
      const scanned = b.chars.length >= SCAN_MIN_LENGTH && performance.now() - b.last <= SCAN_GAP_MS * 3;
      burst.current = { chars: '', last: 0, before: '' };
      if (scanned) {
        // Keep whatever was typed before the scan; the scanned code isn't search text.
        onValueChange(b.before);
        onScan(b.chars.trim());
      } else if (e.currentTarget.value.trim()) {
        onSubmitText(e.currentTarget.value.trim());
      }
      return;
    }
    if (e.key === 'Escape' && e.currentTarget.value) {
      // Clear first; a second Esc does nothing here (focus is already on scan).
      e.preventDefault();
      onValueChange('');
      return;
    }
    if (e.key === 'ArrowDown' && onArrowDown) {
      e.preventDefault();
      onArrowDown();
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) track(e.key, e.currentTarget.value);
  }

  const Icon = status ? statusIcon[status.tone] : null;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-fg">
        Scan a tag, or search by name or SKU
      </label>
      <motion.div animate={controls} className="relative flex items-center">
        <ScanBarcode className="pointer-events-none absolute left-3 size-5 text-fg-subtle" aria-hidden="true" />
        <input
          ref={input}
          id={id}
          data-scan-input=""
          data-pos-search=""
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          placeholder="Ready to scan…"
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          onKeyDown={onKeyDown}
          aria-describedby={`${id}-status`}
          aria-invalid={status?.tone === 'error' || undefined}
          className={cn(controlBase, 'h-control pl-11 pr-11 text-lg tabular')}
        />
        <span className="absolute right-1.5 inline-flex">
          {loading ? (
            <motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }} className="inline-flex p-2 text-fg-subtle" aria-hidden="true">
              <Loader2 className="size-5" />
            </motion.span>
          ) : value ? (
            <button type="button" onClick={() => { onValueChange(''); input.current?.focus(); }} className={cn('inline-flex size-10 items-center justify-center rounded-md text-fg-subtle hover:bg-surface-muted hover:text-fg', focusRing)} aria-label="Clear search">
              <X className="size-5" aria-hidden="true" />
            </button>
          ) : null}
        </span>
      </motion.div>
      <p id={`${id}-status`} aria-live="assertive" aria-atomic="true" className="min-h-5 text-sm">
        <AnimatePresence mode="wait" initial={false}>
          {status && Icon && (
            <motion.span key={status.message} variants={overlay} initial="hidden" animate="show" exit="exit" className={cn('inline-flex items-start gap-1.5 font-medium', statusClass[status.tone])}>
              <Icon className="mt-px size-4 shrink-0" aria-hidden="true" />
              {status.tone === 'error' && <span className="sr-only">Error: </span>}
              {status.message}
            </motion.span>
          )}
        </AnimatePresence>
      </p>
    </div>
  );
});
