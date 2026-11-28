'use client';

import Link from 'next/link';
import { AlertCircle, ArrowDownToLine, ArrowUpFromLine } from 'lucide-react';
import { useStore } from '@/components/settings/StoreProvider';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { focusRing } from '@/components/ui/styles';
import { useQuery } from '@/hooks/useQuery';
import type { BookingStatus } from '@/lib/booking-status';
import { cn } from '@/lib/cn';
import { eachDay, startOfMonth, type IsoDay } from '@/lib/day';
import { api, errorMessage, type BookingSummary } from '@/services';
import { OverdueBadge } from './shared';
import { calendarRange, type CalendarMode } from './views';
import { usePaths } from '@/components/shells/paths';

/*
 * Calendar view of the bookings list (Phase 7): what happens each day. A pickup is a booking's
 * first day, a return its last rented day (inclusive end date). Month shows up to three per
 * day and "N more"; week lists everything. Status and search filters apply.
 */

/** Every booking overlapping [from, to], all pages (the list caps a page at 100). */
async function fetchRange(from: IsoDay, to: IsoDay, status: BookingStatus | undefined, q: string) {
  const out: BookingSummary[] = [];
  for (let page = 1; page < 50; page++) {
    const res = await api.bookings.list({ from, to, status, q: q || undefined, page, pageSize: 100 });
    out.push(...res.items);
    if (out.length >= res.total || res.items.length === 0) break;
  }
  return out;
}

interface DayEvents {
  pickups: BookingSummary[];
  returns: BookingSummary[];
}

function byDay(rows: BookingSummary[]) {
  const map = new Map<IsoDay, DayEvents>();
  const get = (d: IsoDay) => {
    let e = map.get(d);
    if (!e) map.set(d, (e = { pickups: [], returns: [] }));
    return e;
  };
  for (const b of rows) {
    if (b.status === 'cancelled') continue;
    get(b.startDate).pickups.push(b);
    get(b.endDate).returns.push(b);
  }
  return map;
}

const MAX_CHIPS = 3;

export function BookingsCalendar({ mode, anchor, today, status, q, onOpenWeek }: { mode: CalendarMode; anchor: IsoDay; today: IsoDay; status?: BookingStatus; q: string; onOpenWeek: (day: IsoDay) => void }) {
  const { from, to } = calendarRange(mode, anchor);
  const { day } = useStore();
  const query = useQuery(`bookings-range:${from}:${to}:${status ?? ''}:${q}`, () => fetchRange(from, to, status, q));

  if (!query.data && (query.pending || !query.error)) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading the calendar" className="grid grid-cols-7 gap-px">
        {Array.from({ length: mode === 'week' ? 7 : 35 }, (_, i) => (
          <Skeleton key={i} className={mode === 'week' ? 'h-64' : 'h-24'} />
        ))}
      </div>
    );
  }
  if (!query.data) {
    return <EmptyState tone="error" icon={<AlertCircle />} title="Couldn’t load the calendar" description={errorMessage(query.error)} action={<Button variant="outline" size="sm" onClick={query.reload}>Try again</Button>} />;
  }

  const events = byDay(query.data);
  const days = eachDay(from, to);
  const month = startOfMonth(anchor).slice(0, 7);
  const count = days.reduce((n, d) => n + (events.get(d)?.pickups.length ?? 0) + (events.get(d)?.returns.length ?? 0), 0);
  const weekdays = days.slice(0, 7).map((d) => day(d, { weekday: 'short' }));

  return (
    <div className={cn('flex flex-col gap-3', query.stale && 'opacity-70 transition-opacity')}>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-secondary" aria-label="Calendar legend">
        <li className="inline-flex items-center gap-1.5">
          <ArrowUpFromLine className="size-4" aria-hidden="true" /> Pickup (first day)
        </li>
        <li className="inline-flex items-center gap-1.5">
          <ArrowDownToLine className="size-4" aria-hidden="true" /> Return (last day)
        </li>
      </ul>
      <p className="sr-only" aria-live="polite">
        {count} pickups and returns from {day(from, { day: 'numeric', month: 'long' })} to {day(to, { day: 'numeric', month: 'long' })}.
      </p>
      {count === 0 && <EmptyState size="compact" title={mode === 'week' ? 'Nothing this week' : 'Nothing this month'} description={q || status ? 'No pickups or returns match the filters here.' : 'No pickups or returns on these days.'} />}

      {mode === 'month' ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] table-fixed border-collapse text-sm">
            <caption className="sr-only">Pickups and returns, {day(`${month}-01`, { month: 'long', year: 'numeric' })}</caption>
            <thead>
              <tr>
                {weekdays.map((w) => (
                  <th key={w} scope="col" className="pb-2 text-left text-xs font-semibold text-fg-secondary">
                    {w}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: days.length / 7 }, (_, w) => (
                <tr key={w}>
                  {days.slice(w * 7, w * 7 + 7).map((d) => {
                    const e = events.get(d) ?? { pickups: [], returns: [] };
                    const chips = [...e.pickups.map((b) => ({ b, kind: 'pickup' as const })), ...e.returns.map((b) => ({ b, kind: 'return' as const }))];
                    const outside = d.slice(0, 7) !== month;
                    return (
                      <td key={d} className={cn('h-28 border border-line p-1.5 align-top', outside && 'bg-surface-muted', d === today && 'outline outline-2 -outline-offset-2 outline-ink')}>
                        <div className="mb-1 flex items-center justify-between">
                          <span className={cn('text-xs tabular', d === today ? 'font-bold text-fg' : outside ? 'text-fg-subtle' : 'text-fg-secondary')}>
                            {day(d, { day: 'numeric' })}
                            {d === today && <span className="sr-only"> (today)</span>}
                          </span>
                        </div>
                        <ul className="flex flex-col gap-0.5">
                          {chips.slice(0, MAX_CHIPS).map(({ b, kind }) => (
                            <li key={`${kind}-${b.id}`}>
                              <EventChip booking={b} kind={kind} />
                            </li>
                          ))}
                        </ul>
                        {chips.length > MAX_CHIPS && (
                          <button type="button" onClick={() => onOpenWeek(d)} className={cn('mt-0.5 min-h-6 rounded-sm text-xs font-medium text-fg underline underline-offset-2', focusRing)}>
                            {chips.length - MAX_CHIPS} more<span className="sr-only"> on {day(d, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ol className="grid grid-cols-1 gap-3 md:grid-cols-7 md:gap-2">
          {days.map((d) => {
            const e = events.get(d) ?? { pickups: [], returns: [] };
            return (
              <li key={d} className={cn('flex min-h-40 flex-col gap-2 rounded-md border border-line p-2', d === today && 'border-ink')}>
                <h2 className="text-sm font-semibold text-fg">
                  {day(d, { weekday: 'short', day: 'numeric', month: 'short' })}
                  {d === today && <span className="ml-1 text-xs font-medium text-fg-secondary">Today</span>}
                </h2>
                <EventList title="Pickups" kind="pickup" items={e.pickups} />
                <EventList title="Returns" kind="return" items={e.returns} today={today} />
                {!e.pickups.length && !e.returns.length && <p className="text-xs text-fg-subtle">Nothing</p>}
              </li>
            );
          })}
        </ol>
      )}
      <p className="text-sm text-fg-subtle">Whole store days. The return day is the last rented day; the cleaning buffer comes after it (see the item’s availability in Inventory).</p>
    </div>
  );
}

function EventChip({ booking: b, kind }: { booking: BookingSummary; kind: 'pickup' | 'return' }) {
  const paths = usePaths();
  const Icon = kind === 'pickup' ? ArrowUpFromLine : ArrowDownToLine;
  return (
    <Link
      href={paths.booking(b.id)}
      title={`${kind === 'pickup' ? 'Pickup' : 'Return'}: ${b.customerName} · ${b.bookingNumber}`}
      className={cn('flex min-h-6 min-w-0 items-center gap-1 rounded-sm px-1 text-xs hover:bg-surface-sunken', kind === 'return' && b.overdueDays ? 'bg-danger-subtle text-danger-text' : 'bg-surface-muted text-fg', focusRing)}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span className="sr-only">{kind === 'pickup' ? 'Pickup' : 'Return'}: </span>
      <span className="truncate">{b.customerName}</span>
      {kind === 'return' && b.overdueDays ? <span className="sr-only">, {b.overdueDays} days late</span> : null}
    </Link>
  );
}

function EventList({ title, kind, items, today }: { title: string; kind: 'pickup' | 'return'; items: BookingSummary[]; today?: IsoDay }) {
  const paths = usePaths();
  if (!items.length) return null;
  const Icon = kind === 'pickup' ? ArrowUpFromLine : ArrowDownToLine;
  return (
    <div className="flex flex-col gap-1">
      <p className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-fg-secondary">
        <Icon className="size-3.5" aria-hidden="true" />
        {title} <span className="tabular">{items.length}</span>
      </p>
      <ul className="flex flex-col gap-1">
        {items.map((b) => (
          <li key={b.id}>
            <Link href={paths.booking(b.id)} className={cn('flex flex-col rounded-sm border border-line px-2 py-1 text-xs hover:bg-surface-muted', focusRing)}>
              <span className="truncate font-medium text-fg">{b.customerName}</span>
              <span className="truncate text-fg-secondary">
                {b.firstItemName}
                {b.itemCount > 1 && ` + ${b.itemCount - 1}`}
              </span>
              <span className="flex flex-wrap items-center gap-1 text-fg-subtle">
                <span className="tabular">{b.bookingNumber}</span>
                {today && kind === 'return' && <OverdueBadge days={b.overdueDays} size="sm" />}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
