'use client';

import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { useStore } from '@/components/settings/StoreProvider';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import type { IsoDay } from '@/lib/day';
import { duration } from '@/lib/motion';
import { changeBp, formatBp } from '@/lib/reports';
import { errorMessage } from '@/services';

/*
 * Pieces every report panel uses (D-203). Charts here are text first: every bar has its value
 * written beside it, every change says "up" or "down" with an arrow, and each panel opens with
 * a sentence that sums it up, so nothing depends on colour or on seeing the chart.
 */

export interface Comparison {
  from: IsoDay;
  to: IsoDay;
}

/** "Up 12.5% on 13 Sept – 12 Oct" with an arrow; "New" when the earlier figure was zero. */
export function Delta({ current, previous, compare, invert, kind = 'percent' }: { current: number; previous: number | undefined; compare: Comparison | undefined; invert?: boolean; kind?: 'percent' | 'points' }) {
  const { day, settings } = useStore();
  if (!compare || previous === undefined) return null;
  // The year only when it isn't this one (same period last year).
  const earlier = compare.to.slice(0, 4) !== String(new Date().getFullYear());
  const when = `${day(compare.from)} – ${day(compare.to, earlier ? { day: 'numeric', month: 'short', year: 'numeric' } : undefined)}`;
  const bp = kind === 'points' ? current - previous : changeBp(current, previous);
  if (bp === null) return <span className="text-fg-secondary">New: nothing on {when}</span>;
  const dir = bp > 0 ? 'up' : bp < 0 ? 'down' : 'flat';
  const Icon = dir === 'up' ? ArrowUpRight : dir === 'down' ? ArrowDownRight : Minus;
  const amount = kind === 'points' ? `${formatBp(Math.abs(bp), settings?.locale)} pts` : formatBp(Math.abs(bp), settings?.locale);
  // `invert`: a rise is bad news (overdue items). The words carry it; the weight only adds to them.
  const worse = invert ? dir === 'up' : dir === 'down';
  return (
    <span className={cn('inline-flex items-center gap-1', worse ? 'text-fg' : 'text-fg-secondary')}>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>
        {dir === 'flat' ? 'No change' : `${dir === 'up' ? 'Up' : 'Down'} ${amount}`} on {when}
      </span>
    </span>
  );
}

export interface Bar {
  id: string;
  label: ReactNode;
  value: number;
  /** The value as text, always shown beside the bar. */
  display: string;
  detail?: ReactNode;
}

/** Horizontal bars as a list: label, bar, value in words. `max` defaults to the largest value. */
export function BarList({ bars, label, max }: { bars: Bar[]; label: string; max?: number }) {
  const top = max ?? Math.max(1, ...bars.map((b) => b.value));
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {bars.map((b) => (
        <li key={b.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1">
          <span className="min-w-0 truncate text-sm text-fg">{b.label}</span>
          <span className="text-sm font-medium tabular text-fg">{b.display}</span>
          <span className="col-span-2 h-2 overflow-hidden rounded-full bg-surface-sunken" aria-hidden="true">
            <span className="block h-full rounded-full bg-ink" style={{ width: `${Math.min(100, (b.value / top) * 100)}%` }} />
          </span>
          {b.detail && <span className="col-span-2 text-xs text-fg-subtle">{b.detail}</span>}
        </li>
      ))}
    </ul>
  );
}

/** The panel's one-sentence summary: the text alternative for its charts. `title` is the panel's (visually hidden) heading. */
export function Summary({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h2 className="sr-only">{title}</h2>
      <p className="max-w-prose text-base text-fg-secondary" aria-live="polite">
        {children}
      </p>
    </>
  );
}

export function PanelSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={`Loading ${label}`} className="flex flex-col gap-section">
      <Skeleton shape="text" className="w-96 max-w-full" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
      <Card padding="md">
        <Skeleton className="h-64 w-full" />
      </Card>
    </div>
  );
}

export function PanelError({ error, onRetry, what }: { error: unknown; onRetry: () => void; what: string }) {
  return (
    <EmptyState
      tone="error"
      icon={<AlertCircle />}
      title={`Couldn’t load ${what}`}
      description={errorMessage(error)}
      action={
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      }
    />
  );
}

/** Dims a panel while the next period loads; the figures stay readable (never blanked). */
export function Refreshing({ refreshing, children }: { refreshing: boolean; children: ReactNode }) {
  return (
    <motion.div aria-busy={refreshing || undefined} className="flex flex-col gap-section" initial={false} animate={{ opacity: refreshing ? 0.6 : 1 }} transition={{ duration: duration.fast }}>
      {children}
    </motion.div>
  );
}

export const share = (part: number, whole: number, locale?: string) => (whole > 0 ? formatBp(Math.round((part * 10_000) / whole), locale, 0) : '—');
