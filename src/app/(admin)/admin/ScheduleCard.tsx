'use client';

import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Check, Phone } from 'lucide-react';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { Tabs } from '@/components/ui/Tabs';
import { focusRing } from '@/components/ui/styles';
import { cn } from '@/lib/cn';
import type { DashboardDTO, ScheduleItem } from '@/services';

type Day = 'today' | 'tomorrow';

export interface ScheduleCardProps {
  data: DashboardDTO | undefined;
  loading: boolean;
  error: { message: string; onRetry: () => void } | null;
  onOpenBooking: (id: string) => void;
}

/** Today's and tomorrow's pickups and returns, with quick actions (D-84). */
export function ScheduleCard({ data, loading, error, onOpenBooking }: ScheduleCardProps) {
  const [day, setDay] = useState<Day>('today');
  const { day: fmtDay } = useStore();
  const rows = data?.schedule[day] ?? [];
  const pending = rows.filter((r) => !r.done).length;

  const columns: DataTableColumn<ScheduleItem>[] = [
    {
      id: 'kind',
      header: 'What',
      className: 'w-32',
      cell: (r) =>
        r.done ? (
          <Badge tone="success" icon={<Check />} size="sm">
            {r.kind === 'pickup' ? 'Picked up' : 'Returned'}
          </Badge>
        ) : (
          <Badge tone={r.kind === 'pickup' ? 'info' : 'neutral'} icon={r.kind === 'pickup' ? <ArrowUpRight /> : <ArrowDownLeft />} size="sm">
            {r.kind === 'pickup' ? 'Pickup' : 'Return'}
          </Badge>
        ),
    },
    {
      id: 'customer',
      header: 'Customer',
      cell: (r) => (
        <span className="flex flex-col">
          <span className={cn('font-medium', r.done ? 'text-fg-secondary' : 'text-fg')}>{r.booking.customerName}</span>
          <span className="whitespace-nowrap text-xs tabular text-fg-subtle">{r.booking.bookingNumber}</span>
        </span>
      ),
    },
    {
      id: 'items',
      wrap: true,
      header: 'Items',
      cell: (r) => (
        <span className="text-fg-secondary">
          {r.booking.firstItemName}
          {r.booking.itemCount > 1 && <span className="text-fg-subtle"> + {r.booking.itemCount - 1}</span>}
        </span>
      ),
    },
    {
      id: 'balance',
      header: 'Balance',
      align: 'right',
      className: 'w-28',
      cell: (r) => (r.booking.balanceDue > 0 ? <StoreMoney amount={r.booking.balanceDue} className="font-medium text-warning-text" /> : <span className="text-fg-subtle">Paid</span>),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      className: 'w-40',
      cell: (r) => (
        <span className="flex items-center justify-end gap-1">
          {r.booking.customerPhone && (
            <a
              href={`tel:${r.booking.customerPhone.replace(/\s/g, '')}`}
              aria-label={`Call ${r.booking.customerName}, ${r.booking.customerPhone}`}
              title={`Call ${r.booking.customerPhone}`}
              className={cn('inline-flex size-9 items-center justify-center rounded-md text-fg hover:bg-surface-muted', focusRing)}
            >
              <Phone className="size-4" aria-hidden="true" />
            </a>
          )}
          <Button size="sm" variant="outline" onClick={() => onOpenBooking(r.booking.id)} aria-label={`Details for ${r.booking.customerName}, ${r.booking.bookingNumber}`}>
            Details
          </Button>
        </span>
      ),
    },
  ];

  return (
    <Card padding="md" className="flex flex-col">
      <CardHeader
        eyebrow={data ? `${fmtDay(data.today, { weekday: 'long', day: 'numeric', month: 'long' })}` : 'Schedule'}
        title="Pickups and returns"
        actions={data && <span className="text-sm text-fg-secondary">{pending} still to do</span>}
      />
      <Tabs<Day>
        label="Pickups and returns day"
        value={day}
        onValueChange={setDay}
        items={[
          { value: 'today', label: 'Today', count: data?.schedule.today.length },
          { value: 'tomorrow', label: 'Tomorrow', count: data?.schedule.tomorrow.length },
        ]}
      />
      <DataTable
        className="mt-3"
        caption={`Pickups and returns ${day}`}
        columns={columns}
        rows={rows}
        getRowId={(r) => `${r.kind}-${r.booking.id}`}
        loading={loading && !data}
        error={error}
        pageSize={6}
        empty={{
          title: day === 'today' ? 'Nothing due today' : 'Nothing due tomorrow',
          description: 'No pickups or returns are scheduled. Upcoming bookings are on the Bookings page.',
        }}
      />
    </Card>
  );
}
