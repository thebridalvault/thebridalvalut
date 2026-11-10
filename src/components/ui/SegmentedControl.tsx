'use client';

import { useId, useRef, type KeyboardEvent } from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/cn';
import { spring } from '@/lib/motion';
import { focusRing } from './styles';

export interface SegmentedControlProps<V extends string> {
  /** Accessible name, e.g. "Revenue range". */
  label: string;
  /** A disabled option stays visible with its reason as a tooltip (D-131). */
  options: { value: V; label: string; disabled?: boolean; disabledReason?: string }[];
  value: V;
  onValueChange: (value: V) => void;
  className?: string;
}

/** A small single-choice switch (radiogroup): arrow keys move and select, like native radios. */
export function SegmentedControl<V extends string>({ label, options, value, onValueChange, className }: SegmentedControlProps<V>) {
  const ref = useRef<HTMLDivElement>(null);
  // Unique per instance, so two controls with the same label never share the sliding indicator.
  const layoutId = `seg-${useId()}`;
  function onKeyDown(e: KeyboardEvent) {
    const i = options.findIndex((o) => o.value === value);
    const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    let j = i;
    for (let step = 0; step < options.length; step++) {
      j = (j + delta + options.length) % options.length;
      if (!options[j]!.disabled) break;
    }
    const next = options[j]!;
    if (next.disabled || next.value === value) return;
    onValueChange(next.value);
    ref.current?.querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`)?.focus();
  }
  return (
    <div ref={ref} role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className={cn('inline-flex rounded-md bg-surface-sunken p-0.5', className)}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            data-value={o.value}
            tabIndex={selected ? 0 : -1}
            aria-disabled={o.disabled || undefined}
            title={o.disabled ? o.disabledReason : undefined}
            onClick={() => !o.disabled && onValueChange(o.value)}
            className={cn(
              'relative min-h-9 whitespace-nowrap rounded-sm px-3 text-sm font-medium transition-colors duration-fast',
              selected ? 'text-fg' : o.disabled ? 'cursor-not-allowed text-fg-disabled line-through' : 'text-fg-secondary hover:text-fg',
              focusRing
            )}
          >
            {selected && <motion.span layoutId={layoutId} transition={spring.snappy} aria-hidden="true" className="absolute inset-0 rounded-sm bg-surface shadow-sm" />}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
