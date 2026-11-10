'use client';

import { forwardRef, useEffect, useId, useImperativeHandle, useRef, type InputHTMLAttributes } from 'react';
import { AnimatePresence, motion, useAnimationControls } from 'framer-motion';
import { AlertCircle, CheckCircle2, Loader2, ScanBarcode } from 'lucide-react';
import { cn } from '@/lib/cn';
import { overlay, shake } from '@/lib/motion';
import { controlBase } from './styles';

export interface ScanStatus {
  tone: 'success' | 'error' | 'info';
  message: string;
}

export interface BarcodeInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'size'> {
  /** Called with the trimmed code when Enter arrives (keyboard-wedge scanners send Enter last). */
  onScan: (code: string) => void;
  label?: string;
  /** Result of the last scan, announced politely. Error shakes the field. */
  status?: ScanStatus | null;
  loading?: boolean;
  /**
   * POS mode: refocus after dialogs close or focus is lost to the page, and route stray
   * keystrokes (the scanner "typing" while nothing is focused) into the field.
   */
  keepFocus?: boolean;
  size?: 'md' | 'lg';
}

const statusIcon = { success: CheckCircle2, error: AlertCircle, info: ScanBarcode } as const;
const statusClass = { success: 'text-success-text', error: 'text-danger-text', info: 'text-fg-secondary' } as const;

function dialogOpen() {
  return document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
}

export const BarcodeInput = forwardRef<HTMLInputElement, BarcodeInputProps>(function BarcodeInput(
  { onScan, label = 'Scan or type a barcode', status, loading, keepFocus, size = 'lg', className, id, disabled, placeholder = 'Scan a tag…', ...rest },
  ref
) {
  const auto = useId();
  const inputId = id ?? `scan-${auto}`;
  const statusId = `${inputId}-status`;
  const inner = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => inner.current as HTMLInputElement);
  const controls = useAnimationControls();

  // Shake on each new error without remounting the input (that would drop focus mid-scan).
  useEffect(() => {
    if (status?.tone === 'error') void controls.start(shake);
  }, [status, controls]);

  useEffect(() => {
    if (!keepFocus || disabled) return;
    const focus = () => {
      if (!dialogOpen() && inner.current && document.activeElement !== inner.current) inner.current.focus({ preventScroll: true });
    };
    const bodyHasFocus = () => !document.activeElement || document.activeElement === document.body;

    // Dialogs mount in portals on <body>; when the last one goes, take focus back after Radix restores it.
    let hadDialog = dialogOpen();
    const observer = new MutationObserver(() => {
      const has = dialogOpen();
      if (hadDialog && !has) window.setTimeout(focus, 0);
      hadDialog = has;
    });
    observer.observe(document.body, { childList: true, subtree: false });

    const onFocusOut = () => window.setTimeout(() => bodyHasFocus() && focus(), 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (!bodyHasFocus() || dialogOpen() || e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || !inner.current) return;
      e.preventDefault();
      inner.current.value += e.key;
      focus();
    };
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      observer.disconnect();
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [keepFocus, disabled]);

  const Icon = status ? statusIcon[status.tone] : null;

  return (
    <div className={cn('flex flex-col gap-field-gap', className)}>
      <label htmlFor={inputId} className="text-sm font-medium text-fg">
        {label}
      </label>
      <motion.div animate={controls} className="relative flex items-center">
        <ScanBarcode className="pointer-events-none absolute left-3 size-5 text-fg-subtle" aria-hidden="true" />
        <input
          ref={inner}
          id={inputId}
          data-scan-input=""
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          disabled={disabled}
          placeholder={placeholder}
          aria-describedby={statusId}
          aria-invalid={status?.tone === 'error' || undefined}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const code = e.currentTarget.value.trim();
            e.currentTarget.value = '';
            if (code) onScan(code);
          }}
          className={cn(controlBase, 'pl-11 pr-11 tabular tracking-wide', size === 'lg' ? 'h-control text-lg' : 'h-11 text-base')}
          {...rest}
        />
        {loading && (
          <motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }} className="absolute right-3 inline-flex text-fg-subtle" aria-hidden="true">
            <Loader2 className="size-5" />
          </motion.span>
        )}
      </motion.div>
      <p id={statusId} aria-live="polite" className="min-h-5 text-sm">
        <AnimatePresence mode="wait" initial={false}>
          {status && Icon && (
            <motion.span key={status.message} variants={overlay} initial="hidden" animate="show" exit="exit" className={cn('inline-flex items-center gap-1.5 font-medium', statusClass[status.tone])}>
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              {status.tone === 'error' && <span className="sr-only">Error: </span>}
              {status.message}
            </motion.span>
          )}
        </AnimatePresence>
        {loading && !status && <span className="text-fg-subtle">Looking up…</span>}
      </p>
    </div>
  );
});
