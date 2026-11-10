'use client';

import { useMemo } from 'react';
import { AlertCircle, CalendarCheck } from 'lucide-react';
import { useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { focusRing } from '@/components/ui/styles';
import { useQuery } from '@/hooks/useQuery';
import { dayStates, monthSegments, packLanes, splitWindow, summarize, type DayState } from '@/lib/availability-timeline';
import { BOOKING_STATUS_LABEL } from '@/lib/booking-status';
import { cn } from '@/lib/cn';
import { addDays, addMonths, daysInMonth, diffDays, eachDay, type IsoDay } from '@/lib/day';
import { api, errorMessage, type AvailabilityWindow, type ProductDTO } from '@/services';

/** Months shown: the current one and the next six, so "the next 6 months" is always fully covered. */
export const TIMELINE_MONTHS = 7;

export function timelineRange(today: IsoDay) {
  const from = addMonths(today, 0);
  const lastMonth = addMonths(today, TIMELINE_MONTHS - 1);
  return { from, to: addDays(lastMonth, daysInMonth(lastMonth) - 1) };
}

export const availabilityKey = (id: string, from: IsoDay, to: IsoDay) => `availability:${id}:${from}:${to}`;

const DAY_CLASS: Record<DayState, string> = {
  free: 'bg-cal-available-bg text-cal-available-fg',
  partial: 'bg-[linear-gradient(to_top,var(--cal-booked-bg)_50%,var(--cal-available-bg)_50%)] text-fg',
  booked: 'bg-cal-booked-bg text-cal-booked-fg line-through',
  cleaning: 'pattern-cleaning bg-cal-cleaning-bg text-cal-cleaning-fg',
  unavailable: 'bg-surface-sunken text-fg-disabled',
};

const STATE_LABEL: Record<DayState, string> = { free: 'free', partial: 'partly booked', booked: 'booked', cleaning: 'cleaning', unavailable: 'unavailable' };

const COLS = 31;

/**
 * AD-04 Availability tab. One row per month; day cells show free / booked / cleaning
 * (and partly booked for quantity items), bars below are the blocking windows, packed into
 * lanes. A bar's solid part is the rental, the hatched part its cleaning buffer, both read
 * straight from blockedFrom / blockedUntil. Bars are buttons that open the booking.
 */
export function AvailabilityTimeline({ product, today, onOpenBooking }: { product: ProductDTO; today: IsoDay; onOpenBooking: (bookingId: string) => void }) {
  const { from, to } = timelineRange(today);
  const { data, error, loading, reload } = useQuery(availabilityKey(product.id, from, to), () => api.products.availability(product.id, { from, to }));
  const { day: fmtDay } = useStore();
  const current = data && data.from === from && data.to === to ? data : undefined;

  const view = useMemo(() => {
    if (!current) return null;
    const days = eachDay(current.from, current.to);
    const states = dayStates(days, current.windows, current.usableQty);
    const lanes = packLanes(current.windows);
    const laneOf = new Map<AvailabilityWindow, number>();
    lanes.forEach((lane, i) => lane.forEach((w) => laneOf.set(w, i)));
    const upcoming = days.filter((d) => d >= today);
    const nextFree = upcoming.find((d) => states[d]!.state === 'free' || states[d]!.state === 'partial');
    const months = Array.from({ length: TIMELINE_MONTHS }, (_, i) => {
      const start = addMonths(current.from, i);
      const end = addDays(start, daysInMonth(start) - 1);
      const monthDays = eachDay(start, end);
      const raw = monthSegments(current.windows, start, end).sort((a, b) => laneOf.get(a.window)! - laneOf.get(b.window)! || a.startCol - b.startCol);
      // Lanes empty this month collapse, so each month is only as tall as it needs.
      const usedLanes = [...new Set(raw.map((s) => laneOf.get(s.window)!))].sort((a, b) => a - b);
      const segs = raw.map((s) => ({ ...s, row: usedLanes.indexOf(laneOf.get(s.window)!) + 2 }));
      return { start, end, monthDays, segs, laneCount: usedLanes.length, counts: summarize(monthDays.filter((d) => d >= today), states) };
    });
    return { states, months, nextFree, totals: summarize(upcoming, states) };
  }, [current, today]);

  if (!current && (loading || !error)) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading availability" className="flex flex-col gap-3">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    );
  }
  if (!current || !view) {
    return <EmptyState tone="error" icon={<AlertCircle />} title="Couldn’t load availability" description={errorMessage(error)} action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>} />;
  }

  const quantity = current.usableQty > 1 || product.tracking === 'quantity';
  const { totals } = view;

  return (
    <div className="flex flex-col gap-4">
      <h2 className="sr-only">
        Availability from {fmtDay(current.from, { day: 'numeric', month: 'long' })} to {fmtDay(current.to, { day: 'numeric', month: 'long', year: 'numeric' })}
      </h2>
      {current.usableQty === 0 && (
        <Alert tone="warning" title={product.status === 'active' ? 'No usable units' : 'This product can’t be booked right now'}>
          {product.status === 'active' ? 'Every unit is out of service.' : 'It isn’t active.'} Bookings already made still show below and stay valid.
        </Alert>
      )}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Next free day" value={view.nextFree ? (view.nextFree === today ? 'Today' : fmtDay(view.nextFree, { weekday: 'short', day: 'numeric', month: 'short' })) : 'None in range'} />
        <Stat label="Free days ahead" value={String(totals.free + totals.partial)} hint={totals.partial ? `${totals.partial} only partly` : undefined} />
        <Stat label="Booked days ahead" value={String(totals.booked)} />
        <Stat label="Cleaning days ahead" value={String(totals.cleaning)} />
      </dl>

      <TimelineLegend quantity={quantity} />

      <div className="overflow-x-auto rounded-md border border-line">
        <div className="min-w-[60rem]">
          {view.months.map((m) => {
            const label = fmtDay(m.start, { month: 'long', year: 'numeric' });
            const summary = `${m.counts.free} free, ${m.counts.partial ? `${m.counts.partial} partly booked, ` : ''}${m.counts.booked} booked, ${m.counts.cleaning} cleaning${m.counts.unavailable ? `, ${m.counts.unavailable} unavailable` : ''}`;
            return (
              <section key={m.start} aria-label={label} className="flex border-b border-line last:border-b-0">
                <div className="flex w-32 shrink-0 flex-col justify-start gap-0.5 border-r border-line bg-surface-muted px-3 py-2">
                  <h3 className="text-sm font-semibold text-fg">{fmtDay(m.start, { month: 'short', year: 'numeric' })}</h3>
                  <p className="text-xs text-fg-subtle">
                    <span className="sr-only">From today: </span>
                    {m.end < today ? 'Past' : `${m.counts.free + m.counts.partial} free`}
                    <span className="sr-only">. {summary}.</span>
                  </p>
                </div>
                <div className="grid flex-1 gap-y-1 px-1 py-1.5" style={{ gridTemplateColumns: `repeat(${COLS}, minmax(1.75rem, 1fr))` }}>
                  {m.monthDays.map((d, i) => {
                    const st = view.states[d]!;
                    const past = d < today;
                    return (
                      <div
                        key={d}
                        aria-hidden="true"
                        title={`${fmtDay(d, { weekday: 'short', day: 'numeric', month: 'short' })}: ${STATE_LABEL[st.state]}${quantity ? ` (${st.free} of ${current.usableQty} free)` : ''}`}
                        style={{ gridColumn: i + 1, gridRow: 1 }}
                        className={cn(
                          'relative mx-px flex h-9 flex-col items-center justify-center rounded-sm text-xs tabular',
                          DAY_CLASS[st.state],
                          past && 'opacity-45',
                          d === today && 'z-10 font-bold outline outline-2 -outline-offset-1 outline-ink'
                        )}
                      >
                        <span>{i + 1}</span>
                        {quantity && current.usableQty > 0 && <span className="text-[10px] leading-none no-underline opacity-80">{st.free}</span>}
                      </div>
                    );
                  })}
                  {m.segs.map((s) => {
                    const w = s.window;
                    const parts = splitWindow(w);
                    const rentalEnd = parts.rented?.until ?? w.blockedFrom;
                    const name = `${w.bookingNumber}, ${w.customerName}, ${BOOKING_STATUS_LABEL[w.status].toLowerCase()}${w.qty > 1 ? `, ${w.qty} units` : ''}`;
                    const when = `${fmtDay(w.startDate)} to ${fmtDay(w.endDate)}${rentalEnd > w.endDate ? `, still out until ${fmtDay(rentalEnd)}` : rentalEnd < w.endDate ? `, back ${fmtDay(rentalEnd)}` : ''}${parts.cleaning ? `, cleaning until ${fmtDay(w.blockedUntil)}` : ''}`;
                    return (
                      <button
                        key={`${w.bookingId}-${s.startCol}`}
                        type="button"
                        onClick={() => onOpenBooking(w.bookingId)}
                        aria-label={`Open booking ${name}: ${when}${s.continuesBefore ? ', continues from last month' : ''}${s.continuesAfter ? ', continues next month' : ''}`}
                        title={`${w.customerName} · ${w.bookingNumber}`}
                        style={{ gridColumn: `${s.startCol} / ${s.endCol + 1}`, gridRow: s.row }}
                        className={cn(
                          'group relative mx-px flex h-7 min-w-0 overflow-hidden border border-cal-booked-fg text-left text-xs hover:shadow-md',
                          s.continuesBefore ? 'rounded-l-none border-l-0' : 'rounded-l-md',
                          s.continuesAfter ? 'rounded-r-none border-r-0' : 'rounded-r-md',
                          focusRing
                        )}
                      >
                        {s.rentedDays > 0 && (
                          <span className="flex min-w-0 items-center gap-1 bg-cal-booked-bg px-1.5 font-medium text-cal-booked-fg" style={{ flexGrow: s.rentedDays, flexBasis: 0 }}>
                            <span className="truncate group-hover:underline">
                              {w.customerName}
                              {w.qty > 1 && ` ×${w.qty}`}
                            </span>
                          </span>
                        )}
                        {s.cleaningDays > 0 && <span aria-hidden="true" className="pattern-cleaning border-l border-dashed border-cal-cleaning-fg bg-cal-cleaning-bg" style={{ flexGrow: s.cleaningDays, flexBasis: 0 }} />}
                      </button>
                    );
                  })}
                  {m.laneCount === 0 && (
                    <p className="flex h-7 items-center px-1 text-xs text-fg-subtle" style={{ gridColumn: `1 / ${COLS + 1}`, gridRow: 2 }}>
                      No bookings this month.
                    </p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      <p className="text-sm text-fg-subtle">
        Each bar is one booking: the solid part is the rental (start to return), the hatched part the cleaning buffer. Select a bar to open the booking. Days count from {fmtDay(current.from, { day: 'numeric', month: 'long' })} to {fmtDay(current.to, { day: 'numeric', month: 'long', year: 'numeric' })}, {diffDays(current.from, current.to) + 1} days in all.
      </p>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-md border border-line px-3 py-2">
      <dt className="text-xs font-medium uppercase tracking-wide text-fg-subtle">{label}</dt>
      <dd className="text-lg font-semibold text-fg tabular">{value}</dd>
      {hint && <dd className="text-xs text-fg-subtle">{hint}</dd>}
    </div>
  );
}

function TimelineLegend({ quantity }: { quantity: boolean }) {
  const items: { label: string; swatch: string; mark?: string }[] = [
    { label: 'Free', swatch: DAY_CLASS.free, mark: '1' },
    ...(quantity ? [{ label: 'Partly booked (number = free units)', swatch: DAY_CLASS.partial, mark: '1' }] : []),
    { label: 'Booked', swatch: DAY_CLASS.booked, mark: '1' },
    { label: 'Cleaning', swatch: DAY_CLASS.cleaning, mark: '1' },
    { label: 'Today', swatch: 'bg-surface outline outline-2 -outline-offset-1 outline-ink font-bold', mark: '1' },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-fg-secondary" aria-label="Timeline legend">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-2">
          <span aria-hidden="true" className={cn('inline-flex size-5 items-center justify-center rounded-sm text-xs tabular', i.swatch)}>
            {i.mark}
          </span>
          {i.label}
        </li>
      ))}
      <li className="inline-flex items-center gap-2">
        <span aria-hidden="true" className="inline-flex h-4 w-10 overflow-hidden rounded-sm border border-cal-booked-fg">
          <span className="flex-[3] bg-cal-booked-bg" />
          <span className="pattern-cleaning flex-[2] border-l border-dashed border-cal-cleaning-fg bg-cal-cleaning-bg" />
        </span>
        A booking (select to open)
      </li>
      <li className="inline-flex items-center gap-2">
        <CalendarCheck className="size-4" aria-hidden="true" />
        Faded days are in the past
      </li>
    </ul>
  );
}
