'use client';

import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/cn';
import { spring } from '@/lib/motion';
import { focusRing } from './styles';

export interface TabItem<V extends string = string> {
  value: V;
  label: ReactNode;
  /** Optional count shown after the label (e.g. "Overdue 3"). */
  count?: number;
  disabled?: boolean;
  /** Panel content. Omit to render panels yourself (use `tabPanelProps`). */
  content?: ReactNode;
}

export interface TabsProps<V extends string = string> {
  items: TabItem<V>[];
  value: V;
  onValueChange: (value: V) => void;
  /** Accessible name for the tab list. */
  label: string;
  size?: 'md' | 'lg';
  className?: string;
}

/** Ids for a tab and its panel, for callers rendering panels themselves. */
export function tabIds(base: string, value: string) {
  return { tab: `${base}-tab-${value}`, panel: `${base}-panel-${value}` };
}

export function Tabs<V extends string = string>({ items, value, onValueChange, label, size = 'md', className }: TabsProps<V>) {
  const base = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const enabled = items.filter((i) => !i.disabled);

  function onKeyDown(e: KeyboardEvent) {
    const idx = enabled.findIndex((i) => i.value === value);
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = (idx + 1) % enabled.length;
    if (e.key === 'ArrowLeft') next = (idx - 1 + enabled.length) % enabled.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = enabled.length - 1;
    if (next === null) return;
    e.preventDefault();
    const target = enabled[next]!;
    onValueChange(target.value);
    listRef.current?.querySelector<HTMLButtonElement>(`#${CSS.escape(tabIds(base, target.value).tab)}`)?.focus();
  }

  const active = items.find((i) => i.value === value);

  return (
    <div className={className}>
      <div ref={listRef} role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex gap-1 overflow-x-auto border-b border-line">
        {items.map((item) => {
          const selected = item.value === value;
          const ids = tabIds(base, item.value);
          return (
            <button
              key={item.value}
              id={ids.tab}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={item.content !== undefined ? ids.panel : undefined}
              tabIndex={selected ? 0 : -1}
              disabled={item.disabled}
              onClick={() => onValueChange(item.value)}
              className={cn(
                'relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-t-sm px-3 transition-colors duration-fast',
                size === 'lg' ? 'min-h-12 text-base' : 'min-h-target text-sm',
                selected ? 'font-semibold text-fg' : 'font-medium text-fg-subtle hover:text-fg',
                'disabled:cursor-not-allowed disabled:text-fg-disabled',
                focusRing
              )}
            >
              {item.label}
              {item.count !== undefined && (
                <span className={cn('rounded-full px-1.5 text-xs tabular', selected ? 'bg-ink text-white' : 'bg-surface-sunken text-fg-secondary')}>
                  {item.count}
                </span>
              )}
              {selected && (
                <motion.span
                  layoutId={`${base}-underline`}
                  transition={spring.snappy}
                  className="absolute inset-x-0 -bottom-px h-0.5 bg-ink"
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>
      {active?.content !== undefined && (
        <div role="tabpanel" id={tabIds(base, active.value).panel} aria-labelledby={tabIds(base, active.value).tab} tabIndex={0} className={cn('pt-4', focusRing)}>
          {active.content}
        </div>
      )}
    </div>
  );
}
