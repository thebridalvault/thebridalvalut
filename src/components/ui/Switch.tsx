'use client';

import { forwardRef, useId, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/cn';
import { spring } from '@/lib/motion';
import { focusRing } from './styles';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  /** Text shown beside the track so state never relies on colour or position alone. */
  onText?: string;
  offText?: string;
  id?: string;
  className?: string;
}

export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(function Switch(
  { checked, onCheckedChange, label, description, disabled, onText = 'On', offText = 'Off', id, className },
  ref
) {
  const auto = useId();
  const switchId = id ?? `sw-${auto}`;
  const labelId = `${switchId}-label`;
  const descId = description ? `${switchId}-desc` : undefined;

  return (
    <div className={cn('flex min-h-target items-center justify-between gap-4 py-2', className)}>
      <span className="flex flex-col gap-0.5">
        <span id={labelId} className={cn('text-base text-fg', disabled && 'text-fg-disabled')}>
          {label}
        </span>
        {description && (
          <span id={descId} className="text-sm text-fg-subtle">
            {description}
          </span>
        )}
      </span>
      <button
        ref={ref}
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={descId}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          'group relative inline-flex min-h-target shrink-0 items-center gap-2 rounded-md disabled:cursor-not-allowed',
          focusRing
        )}
      >
        {/* Both labels share one grid cell, so the track stays put and longer labels ("Shown", "Not featured") fit. */}
        <span className={cn('grid min-w-7 text-right text-sm font-medium tabular', disabled ? 'text-fg-disabled' : 'text-fg-secondary')} aria-hidden="true">
          <span className="invisible col-start-1 row-start-1">{onText}</span>
          <span className="invisible col-start-1 row-start-1">{offText}</span>
          <span className="col-start-1 row-start-1">{checked ? onText : offText}</span>
        </span>
        <span
          aria-hidden="true"
          className={cn(
            'relative inline-flex h-7 w-12 items-center rounded-full border p-0.5 transition-colors duration-base',
            checked ? 'justify-end border-ink bg-ink' : 'justify-start border-line-strong bg-surface-sunken',
            disabled && 'border-line bg-surface-disabled'
          )}
        >
          <motion.span
            layout
            transition={spring.snappy}
            className={cn('aspect-square h-full rounded-full shadow-sm', checked ? 'bg-surface' : 'bg-surface ring-1 ring-line-strong', disabled && 'bg-surface-muted')}
          />
        </span>
      </button>
    </div>
  );
});
