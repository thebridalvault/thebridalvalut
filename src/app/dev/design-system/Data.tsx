'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { DateRangePicker, type DateRange, type DayAvailability } from '@/components/ui/DateRangePicker';
import { Money } from '@/components/ui/Money';
import { StatusPill } from '@/components/ui/StatusPill';
import { Tabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { BOOKING_STATUSES, type BookingStatus } from '@/lib/booking-status';
import { addDays, eachDay, formatDayLabel, type IsoDay } from '@/lib/day';
import { Group, Section } from './parts';

/* Demo store settings. Real values come from StoreSettings. */
const DEMO = { currency: 'GBP', minorDigits: 2, locale: 'en-GB', today: '2026-11-08' as IsoDay, bufferDays: 2 };

interface BookingRow {
  id: string;
  invoice: string;
  customer: string;
  status: BookingStatus;
  start: IsoDay;
  end: IsoDay;
  total: number;
}

const NAMES = ['Amara Okafor', 'Beatriz Lima', 'Chloé Martin', 'Devi Raman', 'Elena Rossi', 'Farah Haddad', 'Grace Kim', 'Hana Sato', 'Isla Murray', 'Jade Wilson', 'Keira Byrne'];

const ROWS: BookingRow[] = Array.from({ length: 32 }, (_, i) => {
  const start = addDays(DEMO.today, (i * 3) % 40 - 10);
  return {
    id: `b${i + 1}`,
    invoice: `TBV-2026-${String(184 + i).padStart(6, '0')}`,
    customer: NAMES[i % NAMES.length]!,
    status: BOOKING_STATUSES[1 + (i % 5)]!,
    start,
    end: addDays(start, 2 + (i % 5)),
    total: 25000 + ((i * 7919) % 90000),
  };
});

const shortDay = (d: IsoDay) => formatDayLabel(d, { day: 'numeric', month: 'short' }, DEMO.locale);

const COLUMNS: DataTableColumn<BookingRow>[] = [
  { id: 'invoice', header: 'Invoice', cell: (r) => <span className="font-medium tabular">{r.invoice}</span>, sortValue: (r) => r.invoice },
  { id: 'customer', header: 'Customer', cell: (r) => r.customer, sortValue: (r) => r.customer },
  { id: 'status', header: 'Status', cell: (r) => <StatusPill status={r.status} size="sm" />, sortValue: (r) => r.status, filterValue: (r) => r.status.replace('_', ' ') },
  { id: 'dates', header: 'Dates', cell: (r) => <span className="tabular">{shortDay(r.start)} – {shortDay(r.end)}</span>, sortValue: (r) => r.start },
  { id: 'total', header: 'Total', align: 'right', cell: (r) => <Money amount={r.total} currency={DEMO.currency} minorDigits={DEMO.minorDigits} locale={DEMO.locale} />, sortValue: (r) => r.total },
];

type TableState = 'data' | 'loading' | 'empty' | 'error';

/* Two existing rentals for one gown: each blocks [start, end + buffer]. */
const UNAVAILABLE = ((): Partial<Record<IsoDay, DayAvailability>> => {
  const out: Partial<Record<IsoDay, DayAvailability>> = {};
  for (const [s, e] of [[6, 9], [19, 21]] as const) {
    const start = addDays(DEMO.today, s);
    const end = addDays(DEMO.today, e);
    for (const d of eachDay(start, end)) out[d] = 'booked';
    for (const d of eachDay(addDays(end, 1), addDays(end, DEMO.bufferDays))) out[d] = 'cleaning';
  }
  return out;
})();

export function Data() {
  const { toast } = useToast();
  const [state, setState] = useState<TableState>('data');
  const [range, setRange] = useState<DateRange>({ start: null, end: null });

  return (
    <Section id="data" title="Data" intro="DataTable sorts, filters and pages in the browser, or hands those to the server in manual mode for Paged<T> lists.">
      <Group title="DataTable" note="Click a column header to sort. Search matches invoice, customer and status. Rows are keyboard-focusable when clickable.">
        <Tabs
          label="Table state"
          value={state}
          onValueChange={setState}
          items={[
            { value: 'data', label: 'With data' },
            { value: 'loading', label: 'Loading' },
            { value: 'empty', label: 'Empty' },
            { value: 'error', label: 'Error' },
          ]}
        />
        <DataTable
          caption="Bookings"
          columns={COLUMNS}
          rows={state === 'empty' ? [] : ROWS}
          getRowId={(r) => r.id}
          loading={state === 'loading'}
          error={state === 'error' ? { message: 'The server did not respond (demo).', onRetry: () => setState('data') } : null}
          empty={{ title: 'No bookings yet', description: 'Rentals you book appear here.', action: <Button size="sm" leftIcon={<Plus className="size-4" />}>New rental</Button> }}
          searchable
          searchPlaceholder="Search"
          pageSize={8}
          initialSort={{ columnId: 'dates', direction: 'asc' }}
          onRowClick={(r) => toast({ title: `Open ${r.invoice}`, description: 'Booking detail arrives in Phase 7.', tone: 'info' })}
          rowLabel={(r) => `Open booking ${r.invoice} for ${r.customer}`}
          toolbar={<Button size="sm" variant="outline">Export CSV</Button>}
        />
      </Group>

      <Group title="DateRangePicker" note={`Demo today is ${shortDay(DEMO.today)}; buffer is ${DEMO.bufferDays} days. Days whose window would touch a booking or cleaning day can't be picked. Arrow keys move, PageUp/PageDown change month.`}>
        <div className="max-w-4xl rounded-lg border border-line bg-surface p-5">
          <DateRangePicker label="Rental dates" value={range} onChange={setRange} today={DEMO.today} unavailable={UNAVAILABLE} bufferDays={DEMO.bufferDays} locale={DEMO.locale} />
          {range.start && (
            <div className="mt-4">
              <Button size="sm" variant="ghost" onClick={() => setRange({ start: null, end: null })}>Clear dates</Button>
            </div>
          )}
        </div>
      </Group>
    </Section>
  );
}
