'use client';

import { useId, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import { spring } from '@/lib/motion';

export interface RadioOption<V extends string = string> {
  value: V;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}

export interface RadioGroupProps<V extends string = string> {
  legend: ReactNode;
  options: RadioOption<V>[];
  value: V | undefined;
  onValueChange: (value: V) => void;
  name?: string;
  hideLegend?: boolean;
  error?: string;
  orientation?: 'vertical' | 'horizontal';
  disabled?: boolean;
  className?: string;
}

/* Native radios inside a fieldset: arrow-key navigation and grouping come for free. */
export function RadioGroup<V extends string = string>({
  legend,
  options,
  value,
  onValueChange,
  name,
  hideLegend,
  error,
  orientation = 'vertical',
  disabled,
  className,
}: RadioGroupProps<V>) {
  const auto = useId();
  const groupName = name ?? `rg-${auto}`;
  const errorId = error ? `${groupName}-error` : undefined;

  return (
    <fieldset className={cn('flex flex-col gap-1', className)} aria-describedby={errorId} disabled={disabled}>
      <legend className={cn('mb-1 text-sm font-medium text-fg', hideLegend && 'sr-only')}>{legend}</legend>
      <div className={cn('flex', orientation === 'vertical' ? 'flex-col' : 'flex-wrap gap-x-6')}>
        {options.map((o) => {
          const id = `${groupName}-${o.value}`;
          const selected = value === o.value;
          const off = disabled || o.disabled;
          return (
            <div key={o.value} className="group flex min-h-target items-start gap-3 py-2.5">
              <span className="relative mt-px inline-flex size-5 shrink-0">
                <input
                  id={id}
                  type="radio"
                  name={groupName}
                  value={o.value}
                  checked={selected}
                  disabled={off}
                  onChange={() => onValueChange(o.value)}
                  className="peer absolute -inset-3 z-10 cursor-pointer opacity-0 disabled:cursor-not-allowed"
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none inline-flex size-5 items-center justify-center rounded-full border border-line-strong bg-surface transition-colors duration-fast',
                    'group-hover:border-ink peer-checked:border-ink',
                    'peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
                    'peer-disabled:border-line peer-disabled:bg-surface-disabled',
                    error && 'border-danger'
                  )}
                >
                  {selected && (
                    <motion.span
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={spring.snappy}
                      className={cn('size-2.5 rounded-full', off ? 'bg-fg-disabled' : 'bg-ink')}
                    />
                  )}
                </span>
              </span>
              <span className="flex flex-col gap-0.5">
                <label htmlFor={id} className={cn('cursor-pointer text-base text-fg', off && 'cursor-not-allowed text-fg-disabled')}>
                  {o.label}
                </label>
                {o.description && <span className="text-sm text-fg-subtle">{o.description}</span>}
              </span>
            </div>
          );
        })}
      </div>
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-sm font-medium text-danger-text">
          <AlertCircle className="mt-px size-4 shrink-0" aria-hidden="true" />
          <span className="sr-only">Error: </span>
          {error}
        </p>
      )}
    </fieldset>
  );
}
