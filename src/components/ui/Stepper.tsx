'use client';

import { useId, useState, type KeyboardEvent } from 'react';
import { Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/cn';
import { IconButton } from './IconButton';
import { focusRing } from './styles';

export interface StepperProps {
  value: number;
  onValueChange: (value: number) => void;
  /** Accessible name, e.g. "Copies" or "Quantity". */
  label: string;
  hideLabel?: boolean;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  size?: 'md' | 'lg' | 'xl';
  className?: string;
}

/** Numeric quantity stepper (label copies, cart quantity). See DECISIONS D-35. */
export function Stepper({ value, onValueChange, label, hideLabel, min = 0, max = Number.MAX_SAFE_INTEGER, step = 1, disabled, size = 'md', className }: StepperProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const set = (n: number) => onValueChange(clamp(n));

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const map: Record<string, number> = { ArrowUp: value + step, ArrowDown: value - step, PageUp: value + step * 10, PageDown: value - step * 10 };
    if (e.key in map) { e.preventDefault(); set(map[e.key]!); }
    if (e.key === 'Home' && min > Number.MIN_SAFE_INTEGER) { e.preventDefault(); set(min); }
    if (e.key === 'End' && max < Number.MAX_SAFE_INTEGER) { e.preventDefault(); set(max); }
  }

  function commitDraft() {
    if (draft === null) return;
    const n = Number.parseInt(draft, 10);
    if (!Number.isNaN(n)) set(n);
    setDraft(null);
  }

  const height = { md: 'h-11', lg: 'h-12', xl: 'h-14' }[size];

  return (
    <div className={cn('flex flex-col gap-field-gap', className)}>
      <label htmlFor={id} className={cn('text-sm font-medium text-fg', hideLabel && 'sr-only')}>
        {label}
      </label>
      <div className="inline-flex items-center gap-1 self-start rounded-md border border-line-strong bg-surface p-0.5">
        <IconButton label={`Decrease ${label.toLowerCase()}`} icon={<Minus />} size={size} disabled={disabled || value <= min} onClick={() => set(value - step)} tabIndex={-1} />
        <input
          id={id}
          role="spinbutton"
          inputMode="numeric"
          aria-valuenow={value}
          aria-valuemin={min > Number.MIN_SAFE_INTEGER ? min : undefined}
          aria-valuemax={max < Number.MAX_SAFE_INTEGER ? max : undefined}
          disabled={disabled}
          value={draft ?? String(value)}
          onChange={(e) => setDraft(e.target.value.replace(/[^\d-]/g, ''))}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitDraft();
            else onKeyDown(e);
          }}
          className={cn('w-14 rounded-sm bg-transparent text-center text-base font-medium tabular text-fg disabled:text-fg-disabled', height, focusRing)}
        />
        <IconButton label={`Increase ${label.toLowerCase()}`} icon={<Plus />} size={size} disabled={disabled || value >= max} onClick={() => set(value + step)} tabIndex={-1} />
      </div>
    </div>
  );
}
