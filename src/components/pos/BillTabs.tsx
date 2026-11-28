'use client';

import { useRef, type KeyboardEvent } from 'react';
import { CalendarClock, CircleCheck, ShoppingBag, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/cn';
import { focusRing } from '@/components/ui/styles';

export type BillKind = 'sale' | 'rental';

export interface BillTab {
  value: BillKind;
  title: string;
  /** The bill's amount, or what's missing ("Dates needed"). */
  amount: string;
  /** One line under the title: how it's paid. */
  summary: string;
  /** The first thing to fix on this bill, or null when it's ready. */
  issue: string | null;
}

/** Fixed ids: the register has one checkout. */
export const billIds = (v: BillKind) => ({ tab: `pos-bill-tab-${v}`, panel: `pos-bill-panel-${v}` });

/**
 * The two bills of a mixed cart as tabs (D-191, D-209): each card says what it is, what it
 * comes to and whether it's ready, so staff work on one bill at a time. Keyboard as in ui/Tabs.
 */
export function BillTabs({ bills, value, onValueChange }: { bills: BillTab[]; value: BillKind; onValueChange: (v: BillKind) => void }) {
  const listRef = useRef<HTMLDivElement>(null);

  function onKeyDown(e: KeyboardEvent) {
    const idx = bills.findIndex((b) => b.value === value);
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % bills.length;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + bills.length) % bills.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = bills.length - 1;
    if (next === null) return;
    e.preventDefault();
    const target = bills[next]!.value;
    onValueChange(target);
    listRef.current?.querySelector<HTMLButtonElement>(`#${billIds(target).tab}`)?.focus();
  }

  return (
    <div ref={listRef} role="tablist" aria-label="Bills in this checkout" onKeyDown={onKeyDown} className="grid grid-cols-2 gap-2">
      {bills.map((b) => {
        const selected = b.value === value;
        const Icon = b.value === 'sale' ? ShoppingBag : CalendarClock;
        return (
          <button
            key={b.value}
            id={billIds(b.value).tab}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={billIds(b.value).panel}
            tabIndex={selected ? 0 : -1}
            onClick={() => onValueChange(b.value)}
            className={cn(
              'flex min-h-target min-w-0 flex-col items-start gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors duration-fast',
              selected ? 'border-ink bg-surface shadow-sm' : 'border-line bg-surface-muted hover:border-line-strong',
              focusRing
            )}
          >
            <span className="flex w-full items-start gap-1.5 text-xs font-semibold uppercase tracking-wide text-fg-secondary">
              <Icon className="mt-px size-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words leading-tight">{b.title}</span>
            </span>
            <span className="text-base font-semibold tabular text-fg">{b.amount}</span>
            <span className="text-xs text-fg-secondary">{b.summary}</span>
            <span className={cn('mt-0.5 flex items-start gap-1 text-xs font-medium', b.issue ? 'text-warning-text' : 'text-success-text')}>
              {b.issue ? <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" /> : <CircleCheck className="mt-px size-3.5 shrink-0" aria-hidden="true" />}
              <span>{b.issue ?? 'Ready'}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
