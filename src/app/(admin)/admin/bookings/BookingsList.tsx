'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarRange, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { DateRange } from '@/components/admin/DetailParts';
import { FilterBar, SearchFilter, SelectFilter } from '@/components/admin/FilterBar';
import { PageHeader } from '@/components/admin/PageHeader';
import { LIST_PAGE_SIZE } from '@/components/admin/prefetch';
import { BookingsCalendar, BookingsTimeline } from '@/components/bookings/LazyViews';
import { OverdueBadge, PaymentStatus } from '@/components/bookings/shared';
import { calendarRange, timelineFrom, TIMELINE_SPANS, type BookingView, type CalendarMode, type TimelineSpan } from '@/components/bookings/views';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Button } from '@/components/ui/Button';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { DateRangePicker, type DateRange as Range } from '@/components/ui/DateRangePicker';
import { IconButton } from '@/components/ui/IconButton';
import { Modal } from '@/components/ui/Modal';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { StatusPill } from '@/components/ui/StatusPill';
import { Tabs } from '@/components/ui/Tabs';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePagedList } from '@/hooks/usePagedList';
import { useQuery } from '@/hooks/useQuery';
import { useStoreToday } from '@/hooks/useStoreToday';
import { BOOKING_STATUS_LABEL, type BookingStatus } from '@/lib/booking-status';
import { addDays, addMonths, daysInMonth, startOfMonth, weekdayMon, type IsoDay } from '@/lib/day';
import { api, errorMessage, type BookingSummary } from '@/services';
import type { BookingListQuery } from '@/services/bookings';

const TAB_STATUSES = ['reserved', 'picked_up', 'returned', 'completed', 'cancelled'] as const;
type Tab = 'all' | (typeof TAB_STATUSES)[number];

const DUE_OPTIONS = [
  { value: '', label: 'Any' },
  { value: 'pickup_today', label: 'Pickups today' },
  { value: 'return_today', label: 'Returns today' },
  { value: 'overdue', label: 'Overdue' },
];

const DATE_OPTIONS = [
  { value: '', label: 'Any dates' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'next7', label: 'Next 7 days' },
  { value: 'month', label: 'This month' },
  { value: 'custom', label: 'Choose dates…' },
];

export interface BookingFilters {
  q: string;
  tab: string;
  due: string;
  dates: string;
  from: string;
  to: string;
  view: string;
  cal: string;
  span: string;
  at: string;
}

/** Date preset → the store days it covers (bookings whose dates overlap them). */
function presetRange(dates: string, today: IsoDay, custom: { from: string; to: string }): { from?: IsoDay; to?: IsoDay } {
  switch (dates) {
    case 'today':
      return { from: today, to: today };
    case 'week': {
      const from = addDays(today, -weekdayMon(today));
      return { from, to: addDays(from, 6) };
    }
    case 'next7':
      return { from: today, to: addDays(today, 6) };
    case 'month':
      return { from: startOfMonth(today), to: addDays(startOfMonth(today), daysInMonth(today) - 1) };
    case 'custom':
      return custom.from && custom.to ? { from: custom.from, to: custom.to } : {};
    default:
      return {};
  }
}

const preloadViews = () => {
  void BookingsCalendar.preload();
  void BookingsTimeline.preload();
};

/** AD-11 (Phase 7): every booking, by status, as a list, a calendar or a product timeline. Staff use it too (D-140). */
export function BookingsList({ initial }: { initial: BookingFilters }) {
  const router = useRouter();
  const store = useStore();
  const { day, instant } = store;
  const today = useStoreToday(store.settings?.timezone);
  const [f, setF] = useState(initial);
  const set = (patch: Partial<BookingFilters>) => setF((prev) => ({ ...prev, ...patch }));
  const [datesOpen, setDatesOpen] = useState(false);
  const q = useDebouncedValue(f.q.trim(), 250);
  const tab = (['all', ...TAB_STATUSES] as string[]).includes(f.tab) ? (f.tab as Tab) : 'all';
  const view: BookingView = f.view === 'calendar' || f.view === 'timeline' ? f.view : 'list';
  const cal: CalendarMode = f.cal === 'week' ? 'week' : 'month';
  const span: TimelineSpan = f.span in TIMELINE_SPANS ? (f.span as TimelineSpan) : '6w';
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(f.at) ? f.at : today;

  const range = today ? presetRange(f.dates, today, f) : {};
  const base = { q: q || undefined, due: (f.due || undefined) as BookingListQuery['due'], from: range.from, to: range.to };
  const status = tab === 'all' ? undefined : (tab as BookingStatus);
  const waitingForToday = Boolean(f.dates) && !today;
  const list = usePagedList('bookings', { ...base, status }, (args) => api.bookings.list(args), LIST_PAGE_SIZE.bookings);
  const counts = useQuery(waitingForToday ? null : `booking-counts:${JSON.stringify(base)}`, () => api.bookings.counts(base));
  const filtered = Boolean(q || f.due || f.dates || status);

  // Filters and the view live in the URL, so a link or a reload keeps them (other params, e.g. ?scenario=, stay).
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries({ ...f, q })) {
      if (v && !(k === 'tab' && v === 'all') && !(k === 'view' && v === 'list')) sp.set(k, v);
      else sp.delete(k);
    }
    const next = sp.toString();
    if (next !== window.location.search.slice(1)) window.history.replaceState(null, '', next ? `?${next}` : window.location.pathname);
  }, [f, q]);

  const columns: DataTableColumn<BookingSummary>[] = [
    { id: 'booking', header: 'Booking', className: 'w-40', cell: (b) => <span className="whitespace-nowrap font-medium tabular">{b.bookingNumber}</span> },
    {
      id: 'customer',
      header: 'Customer',
      cell: (b) => (
        <span className="flex flex-col">
          <span>{b.customerName}</span>
          {b.customerPhone && <span className="text-xs tabular text-fg-subtle">{b.customerPhone}</span>}
        </span>
      ),
    },
    {
      id: 'items',
      header: 'Items',
      cell: (b) => (
        <span className="text-fg-secondary">
          {b.firstItemName}
          {b.itemCount > 1 && <span className="text-fg-subtle"> + {b.itemCount - 1}</span>}
        </span>
      ),
    },
    { id: 'dates', header: 'Dates', cell: (b) => <DateRange start={b.startDate} end={b.endDate} /> },
    {
      id: 'status',
      header: 'Status',
      cell: (b) => (
        <span className="flex flex-wrap items-center gap-1">
          <StatusPill status={b.status} size="sm" />
          <OverdueBadge days={b.overdueDays} size="sm" />
        </span>
      ),
    },
    { id: 'payment', header: 'Payment', cell: (b) => <PaymentStatus booking={b} size="sm" /> },
    { id: 'deposit', header: 'Deposit held', align: 'right', cell: (b) => (b.depositHeld > 0 ? <StoreMoney amount={b.depositHeld} /> : <span className="text-fg-subtle">—</span>) },
    { id: 'created', header: 'Booked', align: 'right', cell: (b) => <span className="whitespace-nowrap text-fg-subtle">{instant(b.createdAt, { day: 'numeric', month: 'short' })}</span> },
  ];

  const tabs = [
    { value: 'all' as Tab, label: 'All', count: counts.data?.all },
    ...TAB_STATUSES.map((s) => ({ value: s as Tab, label: BOOKING_STATUS_LABEL[s], count: counts.data?.[s] })),
  ];

  /* ---------- calendar and timeline navigation ---------- */
  const move = (dir: -1 | 1) => {
    if (!anchor) return;
    if (view === 'calendar') set({ at: cal === 'month' ? addMonths(anchor, dir) : addDays(anchor, 7 * dir) });
    else set({ at: addDays(anchor, Math.round(TIMELINE_SPANS[span] / 2) * dir) });
  };
  const periodLabel = (() => {
    if (!anchor) return '';
    if (view === 'calendar') {
      if (cal === 'month') return day(startOfMonth(anchor), { month: 'long', year: 'numeric' });
      const r = calendarRange('week', anchor);
      return `${day(r.from, { day: 'numeric', month: 'short' })} – ${day(r.to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
    const from = timelineFrom(anchor);
    return `${day(from, { day: 'numeric', month: 'short' })} – ${day(addDays(from, TIMELINE_SPANS[span] - 1), { day: 'numeric', month: 'short', year: 'numeric' })}`;
  })();

  return (
    <>
      <PageHeader
        title="Bookings"
        description="Every rental after the sale: pickups, returns, cleaning and changes. Open one to act on it."
        actions={
          <span onPointerEnter={preloadViews} onFocus={preloadViews}>
            <SegmentedControl
              label="View"
              value={view}
              onValueChange={(v) => set({ view: v })}
              options={[
                { value: 'list', label: 'List' },
                { value: 'calendar', label: 'Calendar' },
                { value: 'timeline', label: 'Timeline' },
              ]}
              className="[&_button]:min-h-10"
            />
          </span>
        }
      />

      <Tabs label="Booking status" items={tabs} value={tab} onValueChange={(v) => set({ tab: v })} className="mb-4" />

      <FilterBar
        actions={
          view !== 'list' && anchor ? (
            <div className="flex flex-wrap items-center gap-2">
              {view === 'calendar' ? (
                <SegmentedControl label="Calendar range" value={cal} onValueChange={(v) => set({ cal: v })} options={[{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }]} />
              ) : (
                <SegmentedControl label="Timeline range" value={span} onValueChange={(v) => set({ span: v })} options={[{ value: '2w', label: '2 weeks' }, { value: '6w', label: '6 weeks' }, { value: '3m', label: '3 months' }]} />
              )}
              <div className="flex items-center gap-1">
                <IconButton label="Earlier" icon={<ChevronLeft />} variant="outline" onClick={() => move(-1)} />
                <Button variant="outline" size="sm" onClick={() => set({ at: '' })} disabled={!f.at} disabledReason="Already showing today.">
                  Today
                </Button>
                <IconButton label="Later" icon={<ChevronRight />} variant="outline" onClick={() => move(1)} />
              </div>
              <p className="min-w-40 text-sm font-semibold text-fg" aria-live="polite">
                {periodLabel}
              </p>
            </div>
          ) : undefined
        }
      >
        <SearchFilter label="Search" placeholder={view === 'timeline' ? 'Customer, order or item' : 'Order, customer or phone'} value={f.q} onChange={(v) => set({ q: v })} />
        {view === 'list' && (
          <>
            <SelectFilter label="Due" value={f.due} onChange={(v) => set({ due: v })} options={DUE_OPTIONS} />
            <div className="flex w-full items-end gap-1 sm:w-auto">
              <SelectFilter
                label="Dates"
                value={f.dates}
                onChange={(v) => {
                  if (v === 'custom') setDatesOpen(true);
                  else set({ dates: v, from: '', to: '' });
                }}
                options={DATE_OPTIONS.map((o) => (o.value === 'custom' && f.dates === 'custom' && f.from && f.to ? { ...o, label: `${day(f.from)} – ${day(f.to)}` } : o))}
              />
              {f.dates && <IconButton label="Clear dates" icon={<X />} onClick={() => set({ dates: '', from: '', to: '' })} />}
            </div>
          </>
        )}
      </FilterBar>

      {view === 'list' && range.from && range.to && (
        <p className="mb-3 text-sm text-fg-secondary">
          Bookings with any day from <span className="font-medium text-fg">{day(range.from, { day: 'numeric', month: 'long' })}</span> to{' '}
          <span className="font-medium text-fg">{day(range.to, { day: 'numeric', month: 'long' })}</span> (inclusive).
        </p>
      )}

      {view === 'list' ? (
        <DataTable
          caption={`Bookings${status ? `, ${BOOKING_STATUS_LABEL[status].toLowerCase()}` : ''}`}
          columns={columns}
          rows={list.data?.items ?? []}
          getRowId={(b) => b.id}
          {...list.tableState}
          error={list.error ? { message: errorMessage(list.error), onRetry: list.reload } : null}
          pageSize={list.pageSize}
          manual={{ total: list.data?.total ?? 0, page: list.page, onPageChange: list.setPage }}
          onRowClick={(b) => router.push(`/admin/bookings/${b.id}`)}
          rowLabel={(b) => `Open booking ${b.bookingNumber} for ${b.customerName}`}
          empty={
            filtered
              ? {
                  title: f.due === 'overdue' ? 'Nothing overdue' : 'No bookings match',
                  description: f.due === 'overdue' ? 'Every item that’s out is due back on time.' : 'Try another order number, name, status or dates.',
                  action: <Button variant="ghost" size="sm" onClick={() => setF({ ...initial, q: '', tab: 'all', due: '', dates: '', from: '', to: '', view: 'list' })}>Clear filters</Button>,
                }
              : { title: 'No bookings yet', description: 'Rentals booked at the POS appear here.' }
          }
        />
      ) : !anchor || !today ? null : view === 'calendar' ? (
        <BookingsCalendar mode={cal} anchor={anchor} today={today} status={status} q={q} onOpenWeek={(d) => set({ cal: 'week', at: d })} />
      ) : status === 'completed' || status === 'cancelled' ? (
        <div className="rounded-md border border-line p-6 text-sm text-fg-secondary">
          {BOOKING_STATUS_LABEL[status]} bookings don’t block stock, so the timeline doesn’t show them.{' '}
          <Button variant="ghost" size="sm" onClick={() => set({ view: 'list' })}>
            Show them as a list
          </Button>
        </div>
      ) : (
        <BookingsTimeline from={timelineFrom(anchor)} span={span} today={today} statuses={status ? [status] : null} q={q} />
      )}

      {datesOpen && today && (
        <DatesDialog
          today={today}
          locale={store.settings?.locale}
          initial={{ start: f.from || null, end: f.to || null }}
          onClose={() => setDatesOpen(false)}
          onApply={(r) => {
            setDatesOpen(false);
            set(r.start && r.end ? { dates: 'custom', from: r.start, to: r.end } : { dates: '', from: '', to: '' });
          }}
        />
      )}
    </>
  );
}

function DatesDialog({ today, locale, initial, onClose, onApply }: { today: string; locale?: string; initial: Range; onClose: () => void; onApply: (r: Range) => void }) {
  const [range, setRange] = useState<Range>(initial);
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title="Booking dates"
      description="Shows bookings with at least one day in this range. Both days are included."
      footer={
        <>
          <Button variant="ghost" onClick={() => onApply({ start: null, end: null })}>
            Any dates
          </Button>
          <Button variant="dark" leftIcon={<CalendarRange className="size-4" />} onClick={() => onApply(range)} disabled={!range.start || !range.end} disabledReason="Choose a first and a last day.">
            Show bookings
          </Button>
        </>
      }
    >
      <DateRangePicker label="Dates" value={range} onChange={setRange} today={today} minDate={addDays(today, -730)} maxDate={addDays(today, 730)} locale={locale} months={1} hideLegend />
    </Modal>
  );
}
