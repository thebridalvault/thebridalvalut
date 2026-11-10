'use client';

import { forwardRef, useEffect, useId, useImperativeHandle, useRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import { duration, ease } from '@/lib/motion';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
  label: ReactNode;
  description?: ReactNode;
  indeterminate?: boolean;
  invalid?: boolean;
  /** Error text, shown with an icon under the label. Implies invalid. */
  error?: string;
  /**
   * Table rows and cards: no row padding and a visually hidden label (still the accessible
   * name). The input keeps its 44px hit area. Stops click and key events reaching a parent
   * row handler.
   */
  compact?: boolean;
}

/*
 * A native checkbox (keeps semantics, form submission and keyboard behaviour) laid
 * transparently over a drawn box. The whole row is the hit area, at least --target-min tall.
 */
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, description, indeterminate = false, invalid: invalidProp, error, compact, className, id, checked, defaultChecked, disabled, ...rest },
  ref
) {
  const auto = useId();
  const inputId = id ?? `cb-${auto}`;
  const descId = description ? `${inputId}-desc` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const invalid = invalidProp || Boolean(error);
  const inner = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => inner.current as HTMLInputElement);

  useEffect(() => {
    if (inner.current) inner.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return (
    <div
      className={cn('group flex items-start gap-3', compact ? 'items-center' : 'min-h-target py-2.5', disabled && 'cursor-not-allowed', className)}
      onClick={compact ? (e) => e.stopPropagation() : undefined}
      onKeyDown={compact ? (e) => e.stopPropagation() : undefined}
    >
      <span className="relative mt-px inline-flex size-5 shrink-0">
        <input
          ref={inner}
          id={inputId}
          type="checkbox"
          checked={checked}
          defaultChecked={defaultChecked}
          disabled={disabled}
          aria-describedby={[errorId, descId].filter(Boolean).join(' ') || undefined}
          aria-invalid={invalid || undefined}
          className="peer absolute -inset-3 z-10 cursor-pointer opacity-0 disabled:cursor-not-allowed"
          {...rest}
        />
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none inline-flex size-5 items-center justify-center rounded-sm border border-line-strong bg-surface text-white',
            'transition-colors duration-fast',
            'group-hover:border-ink peer-checked:border-ink peer-checked:bg-ink peer-indeterminate:border-ink peer-indeterminate:bg-ink',
            'peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
            'peer-disabled:border-line peer-disabled:bg-surface-disabled peer-disabled:text-fg-disabled',
            invalid && 'border-danger'
          )}
        >
          <svg viewBox="0 0 16 16" className="size-3.5 opacity-0 transition-opacity duration-fast group-has-[:checked]:opacity-100 group-has-[:indeterminate]:opacity-100" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round">
            {indeterminate ? (
              <motion.path d="M4 8h8" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: duration.fast, ease: ease.out }} />
            ) : (
              <motion.path
                d="M3.5 8.5l3 3 6-7"
                initial={false}
                animate={{ pathLength: checked === false ? 0 : 1 }}
                transition={{ duration: duration.base, ease: ease.out }}
              />
            )}
          </svg>
        </span>
      </span>
      <span className={cn('flex flex-col gap-0.5', compact && 'sr-only')}>
        <label htmlFor={inputId} className={cn('cursor-pointer text-base text-fg', disabled && 'cursor-not-allowed text-fg-disabled')}>
          {label}
        </label>
        {description && (
          <span id={descId} className="text-sm text-fg-subtle">
            {description}
          </span>
        )}
        {error && (
          <span id={errorId} className="flex items-start gap-1.5 text-sm font-medium text-danger-text">
            <AlertCircle className="mt-px size-4 shrink-0" aria-hidden="true" />
            <span><span className="sr-only">Error: </span>{error}</span>
          </span>
        )}
      </span>
    </div>
  );
});
