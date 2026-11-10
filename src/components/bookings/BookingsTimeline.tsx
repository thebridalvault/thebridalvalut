'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, AlertTriangle, Clock } from 'lucide-react';
import { useStore } from '@/components/settings/StoreProvider';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { STATUS_META } from '@/components/ui/StatusPill';
import { focusRing } from '@/components/ui/styles';
import { useQuery } from '@/hooks/useQuery';
import { packLanes, splitWindow } from '@/lib/availability-timeline';
import { BOOKING_STATUS_LABEL, type BookingStatus } from '@/lib/booking-status';
import { cn } from '@/lib/cn';
import { addDays, diffDays, eachDay, type IsoDay } from '@/lib/day';
import { api, errorMessage, type CalendarDTO, type CalendarWindow } from '@/services';
import { TIMELINE_SPANS, type TimelineSpan } from './views';

/*
 * Timeline view of the bookings list (Phase 7): one row per product, one bar per blocking
 * window, read straight from blockedFrom / blockedUntil (the double-booking rule). The solid
 * part is the rental, the hatched part the cleaning buffer; days where a product's windows
 * need more units than it has are banded as a clash. Rows are virtualised (only the visible
 * ones are in the DOM), so hundreds of products and thousands of windows scroll smoothly.
 */

const DAY_W: Record<TimelineSpan, number> = { '2w': 56, '6w': 30, '3m': 16 };
const NAME_W = 224;
const LANE_H = 28;
const ROW_PAD = 10;
const HEADER_H = 44;
/** Rows render in blocks of this many, so scrolling re-renders only when a block boundary is crossed. */
const BLOCK = 12;

export const calendarKey = (from: IsoDay, to: IsoDay) => `calendar:${from}:${to}`;

interface Row {
  product: CalendarDTO['products'][number];
  bars: { w: CalendarWindow; lane: number }[];
  lanes: number;
  /** Day columns (0-based) where demand exceeds usable units. */
  clash: number[];
  top: number;
  height: number;
}

function buildRows(data: CalendarDTO, from: IsoDay, span: number, statuses: BookingStatus[] | null, q: string, onlyBooked: boolean): Row[] {
  const byProduct = new Map<string, CalendarWindow[]>();
  const needle = q.trim().toLowerCase();
  for (const w of data.windows) {
    if (statuses && !statuses.includes(w.status)) continue;
    const list = byProduct.get(w.productId) ?? [];
    list.push(w);
    byProduct.set(w.productId, list);
  }
  const days = eachDay(from, addDays(from, span - 1));
  const rows: Row[] = [];
  let top = 0;
  for (const product of data.products) {
    const all = byProduct.get(product.id) ?? [];
    const nameHit = !needle || product.name.toLowerCase().includes(needle) || product.sku.toLowerCase().includes(needle);
    const windows = needle && !nameHit ? all.filter((w) => w.customerName.toLowerCase().includes(needle) || w.bookingNumber.toLowerCase().includes(needle)) : all;
    if ((needle && !nameHit && windows.length === 0) || (onlyBooked && windows.length === 0)) continue;
    const lanes = packLanes(windows);
    const bars = lanes.flatMap((lane, i) => lane.map((w) => ({ w, lane: i })));
    // Same test as the hard rule: a window covers d when blockedFrom <= d && blockedUntil >= d.
    const clash: number[] = [];
    if (windows.length > 1 || product.usableQty < 1) {
      days.forEach((d, i) => {
        let used = 0;
        for (const w of windows) if (w.blockedFrom <= d && w.blockedUntil >= d) used += w.qty;
        if (used > product.usableQty) clash.push(i);
      });
    }
    const height = Math.max(1, lanes.length) * LANE_H + ROW_PAD * 2;
    rows.push({ product, bars, lanes: lanes.length, clash, top, height });
    top += height;
  }
  return rows;
}

/** First row whose bottom is below `y` (rows are sorted by top). */
function firstVisible(rows: Row[], y: number) {
  let lo = 0;
  let hi = rows.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]!.top + rows[mid]!.height <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function BookingsTimeline({ from, span, today, statuses, q }: { from: IsoDay; span: TimelineSpan; today: IsoDay; statuses: BookingStatus[] | null; q: string }) {
  const days = TIMELINE_SPANS[span];
  const to = addDays(from, days - 1);
  const dayW = DAY_W[span];
  const { day } = useStore();
  const { data, error, pending, stale, reload } = useQuery(calendarKey(from, to), () => api.bookings.calendar({ from, to }));
  const [onlyBooked, setOnlyBooked] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const [win, setWin] = useState({ start: 0, end: BLOCK * 3 });

  const rows = useMemo(() => (data ? buildRows(data, data.from, diffDays(data.from, data.to) + 1, statuses, q, onlyBooked) : []), [data, statuses, q, onlyBooked]);
  const shownFrom = data?.from ?? from;
  const shownDays = data ? diffDays(data.from, data.to) + 1 : days;
  const dayList = useMemo(() => eachDay(shownFrom, addDays(shownFrom, shownDays - 1)), [shownFrom, shownDays]);
  const totalH = rows.length ? rows[rows.length - 1]!.top + rows[rows.length - 1]!.height : 0;
  const clashes = rows.filter((r) => r.clash.length > 0);

  // The scroll position picks which rows render: at most once per frame, and only when the
  // visible rows (rounded out to whole blocks) change.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const top = Math.max(0, el.scrollTop - HEADER_H);
      let first = rows.length ? firstVisible(rows, top) : 0;
      let last = first;
      while (last < rows.length && rows[last]!.top < top + el.clientHeight) last++;
      first = Math.max(0, Math.floor(first / BLOCK) * BLOCK - BLOCK);
      last = Math.min(rows.length, Math.ceil(last / BLOCK) * BLOCK + BLOCK);
      setWin((w) => (w.start === first && w.end === last ? w : { start: first, end: last }));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(onScroll);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [rows]);

  // Start scrolled so today is near the left edge.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !data) return;
    const offset = diffDays(data.from, today);
    if (offset > 2 && offset < shownDays) el.scrollLeft = (offset - 2) * dayW;
  }, [data, today, dayW, shownDays]);

  if (!data && (pending || !error)) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading the timeline" className="flex flex-col gap-2">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }
  if (!data) {
    return <EmptyState tone="error" icon={<AlertCircle />} title="Couldn’t load the timeline" description={errorMessage(error)} action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>} />;
  }

  const visible = rows.slice(win.start, win.end);
  const todayCol = diffDays(shownFrom, today);
  const width = NAME_W + shownDays * dayW;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TimelineLegend />
        <Checkbox label="Only items with bookings" checked={onlyBooked} onChange={(e) => setOnlyBooked(e.target.checked)} />
      </div>
      <p className="sr-only" aria-live="polite">
        {rows.length} items, {rows.reduce((n, r) => n + r.bars.length, 0)} bookings from {day(shownFrom, { day: 'numeric', month: 'long' })} to {day(addDays(shownFrom, shownDays - 1), { day: 'numeric', month: 'long' })}.
        {clashes.length ? ` ${clashes.length} ${clashes.length === 1 ? 'item has' : 'items have'} a clash.` : ''}
      </p>
      {clashes.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-danger-text">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <span className="font-medium">
            {clashes.length === 1 ? '1 item needs' : `${clashes.length} items need`} more units than it has on some days:
          </span>
          <span className="text-fg-secondary">{clashes.slice(0, 4).map((r) => r.product.name).join(', ')}{clashes.length > 4 ? ` and ${clashes.length - 4} more` : ''}.</span>
        </p>
      )}

      {rows.length === 0 ? (
        <EmptyState title={q ? 'Nothing matches the search' : 'No bookings in these weeks'} description={q ? 'Try another name, invoice number or item.' : 'Move to other weeks, or show every item.'} />
      ) : (
        <div
          ref={scroller}
          role="region"
          aria-label="Booking timeline: rows are items, bars are blocked days"
          tabIndex={0}
          className={cn('relative h-[min(70dvh,44rem)] overflow-auto rounded-md border border-line bg-surface', focusRing, stale && 'opacity-70 transition-opacity')}
        >
          <div style={{ width, height: totalH + HEADER_H }} className="relative">
            {/* Day header */}
            <div className="sticky top-0 z-20 flex border-b border-line bg-surface" style={{ height: HEADER_H, width }}>
              <div className="sticky left-0 z-10 flex shrink-0 items-end border-r border-line bg-surface px-3 pb-1.5 text-xs font-semibold text-fg-secondary" style={{ width: NAME_W }}>
                Item
              </div>
              {dayList.map((d, i) => {
                const label = day(d, { day: 'numeric' });
                const first = i === 0 || d.endsWith('-01');
                return (
                  <div key={d} aria-hidden="true" className={cn('flex shrink-0 flex-col justify-end border-r border-line pb-1 text-center text-[11px] leading-tight tabular', d === today ? 'bg-ink font-bold text-white' : 'text-fg-subtle')} style={{ width: dayW }}>
                    {first && <span className={cn('truncate px-0.5 font-semibold', d === today ? 'text-white' : 'text-fg-secondary')}>{day(d, { month: 'short' })}</span>}
                    {(dayW >= 24 || i % 7 === 0) && <span>{dayW >= 40 ? day(d, { weekday: 'narrow' }) + ' ' : ''}{label}</span>}
                  </div>
                );
              })}
            </div>

            {/* Rows (only the visible slice) */}
            {visible.map((r) => (
              <TimelineRow key={r.product.id} row={r} from={shownFrom} days={shownDays} dayW={dayW} todayCol={todayCol} today={today} />
            ))}
          </div>
        </div>
      )}
      <p className="text-sm text-fg-subtle">
        Each bar is one booking line: solid is the rental, hatched the cleaning buffer after the return. An item still out after its return day keeps blocking until it can be back and cleaned. Select a bar to open the booking.
      </p>
    </div>
  );
}

function TimelineRow({ row, from, days, dayW, todayCol, today }: { row: Row; from: IsoDay; days: number; dayW: number; todayCol: number; today: IsoDay }) {
  const { day } = useStore();
  const { product } = row;
  const summary = `${row.bars.length} ${row.bars.length === 1 ? 'booking' : 'bookings'}${row.clash.length ? `, clash on ${row.clash.length} ${row.clash.length === 1 ? 'day' : 'days'}` : ''}`;
  return (
    <div role="group" aria-label={`${product.name}: ${summary}`} className="absolute left-0 flex border-b border-line" style={{ top: row.top + HEADER_H, height: row.height, width: NAME_W + days * dayW }}>
      <div className="sticky left-0 z-10 flex shrink-0 flex-col justify-center gap-0.5 border-r border-line bg-surface px-3" style={{ width: NAME_W }}>
        <span className="truncate text-sm font-medium text-fg" title={product.name}>
          {product.name}
        </span>
        <span className="flex items-center gap-1.5 text-xs text-fg-subtle">
          <span className="tabular">{product.sku}</span>
          {product.usableQty !== 1 && <span>· {product.usableQty} usable</span>}
          {row.clash.length > 0 && (
            <Badge tone="danger" size="sm" icon={<AlertTriangle />}>
              Clash
            </Badge>
          )}
        </span>
      </div>
      <div className="relative" style={{ width: days * dayW }}>
        {todayCol >= 0 && todayCol < days && <div aria-hidden="true" className="absolute inset-y-0 border-x border-line-strong bg-surface-muted" style={{ left: todayCol * dayW, width: dayW }} />}
        {row.clash.map((c) => (
          <div key={c} aria-hidden="true" className="absolute inset-y-0 bg-danger-subtle" style={{ left: c * dayW, width: dayW }} />
        ))}
        {row.bars.map(({ w, lane }) => (
          <Bar key={`${w.bookingId}-${w.blockedFrom}-${lane}`} w={w} lane={lane} from={from} days={days} dayW={dayW} today={today} fmt={(d) => day(d, { day: 'numeric', month: 'short' })} />
        ))}
      </div>
    </div>
  );
}

function Bar({ w, lane, from, days, dayW, today, fmt }: { w: CalendarWindow; lane: number; from: IsoDay; days: number; dayW: number; today: IsoDay; fmt: (d: IsoDay) => string }) {
  const startCol = Math.max(0, diffDays(from, w.blockedFrom));
  const endCol = Math.min(days - 1, diffDays(from, w.blockedUntil));
  if (endCol < 0 || startCol > days - 1) return null;
  const { rented, cleaning } = splitWindow(w);
  const span = (r: { from: IsoDay; until: IsoDay } | null) => {
    if (!r) return 0;
    const a = Math.max(startCol, diffDays(from, r.from));
    const b = Math.min(endCol, diffDays(from, r.until));
    return a <= b ? b - a + 1 : 0;
  };
  const rentedDays = span(rented);
  const cleaningDays = span(cleaning);
  const meta = STATUS_META[w.status];
  const Icon = w.overdue ? Clock : meta.icon;
  // Starts with the bar's visible text (WCAG 2.5.3): the name, then ×qty.
  const label = `${w.customerName}${w.qty > 1 ? ` ×${w.qty}` : ''}, ${w.bookingNumber}, ${BOOKING_STATUS_LABEL[w.status].toLowerCase()}${w.qty > 1 ? `, ${w.qty} units` : ''}: ${fmt(w.blockedFrom)} to ${fmt(w.endDate)}${w.overdue ? `, overdue, still out on ${fmt(today)}` : ''}${cleaning ? `, cleaning until ${fmt(w.blockedUntil)}` : ''}`;
  return (
    <Link
      href={`/admin/bookings/${w.bookingId}`}
      aria-label={`${label}. Open the booking.`}
      title={label}
      className={cn(
        'absolute flex overflow-hidden rounded-md border text-xs hover:shadow-md',
        w.overdue ? 'border-2 border-danger' : 'border-cal-booked-fg',
        diffDays(from, w.blockedFrom) < 0 && 'rounded-l-none border-l-0',
        diffDays(from, w.blockedUntil) > days - 1 && 'rounded-r-none border-r-0',
        focusRing
      )}
      style={{ left: startCol * dayW + 1, width: (endCol - startCol + 1) * dayW - 2, top: ROW_PAD + lane * LANE_H, height: LANE_H - 4 }}
    >
      {rentedDays > 0 && (
        <span className={cn('flex min-w-0 items-center gap-1 px-1.5 font-medium', meta.className)} style={{ flexGrow: rentedDays, flexBasis: 0 }}>
          <Icon className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {w.customerName}
            {w.qty > 1 && ` ×${w.qty}`}
          </span>
        </span>
      )}
      {cleaningDays > 0 && <span aria-hidden="true" className="pattern-cleaning border-l border-dashed border-cal-cleaning-fg bg-cal-cleaning-bg" style={{ flexGrow: cleaningDays, flexBasis: 0 }} />}
    </Link>
  );
}

function TimelineLegend() {
  const items = [
    { label: 'Reserved', swatch: STATUS_META.reserved.className },
    { label: 'Picked up', swatch: STATUS_META.picked_up.className },
    { label: 'In cleaning', swatch: STATUS_META.returned.className },
    { label: 'Cleaning buffer', swatch: 'pattern-cleaning bg-cal-cleaning-bg border-dashed border-cal-cleaning-fg' },
    { label: 'Overdue (red edge, clock)', swatch: 'border-2 border-danger bg-surface' },
    { label: 'Clash: more units needed than exist', swatch: 'bg-danger-subtle' },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-fg-secondary" aria-label="Timeline legend">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-2">
          <span aria-hidden="true" className={cn('inline-block h-4 w-6 rounded-sm border border-line', i.swatch)} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}
