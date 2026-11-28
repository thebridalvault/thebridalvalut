'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { DateRange } from '@/components/admin/DetailParts';
import { LIST_PAGE_SIZE, recentBookingsKey } from '@/components/admin/prefetch';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { StatusPill } from '@/components/ui/StatusPill';
import { useQuery } from '@/hooks/useQuery';
import { api, errorMessage, type BookingSummary } from '@/services';

const PAGE_SIZE = LIST_PAGE_SIZE.recentBookings;

/** Newest bookings first (GET /api/bookings). Rows open the booking drawer. */
export function RecentBookingsCard({ onOpenBooking }: { onOpenBooking: (id: string) => void }) {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const { instant } = useStore();
  const { data, error, pending, stale, reload } = useQuery(recentBookingsKey(page), () => api.bookings.list({ page, pageSize: PAGE_SIZE }));

  const columns: DataTableColumn<BookingSummary>[] = [
    { id: 'booking', header: 'Booking', className: 'w-40', cell: (b) => <span className="whitespace-nowrap font-medium tabular">{b.bookingNumber}</span> },
    { id: 'customer', header: 'Customer', cell: (b) => b.customerName },
    {
      id: 'items',
      wrap: true,
      header: 'Items',
      cell: (b) => (
        <span className="text-fg-secondary">
          {b.firstItemName}
          {b.itemCount > 1 && <span className="text-fg-subtle"> + {b.itemCount - 1}</span>}
        </span>
      ),
    },
    { id: 'dates', header: 'Dates', cell: (b) => <DateRange start={b.startDate} end={b.endDate} /> },
    { id: 'status', header: 'Status', cell: (b) => <StatusPill status={b.status} size="sm" /> },
    { id: 'balance', header: 'Balance', align: 'right', cell: (b) => (b.balanceDue > 0 ? <StoreMoney amount={b.balanceDue} className="text-warning-text" /> : <span className="text-fg-subtle">—</span>) },
    { id: 'created', header: 'Booked', align: 'right', cell: (b) => <span className="text-fg-subtle">{instant(b.createdAt, { day: 'numeric', month: 'short' })}</span> },
  ];

  return (
    <Card padding="md">
      <CardHeader
        eyebrow="Latest"
        title="Recent bookings"
        actions={
          <Button variant="ghost" size="sm" rightIcon={<ArrowRight className="size-4" />} onClick={() => router.push('/admin/bookings')}>
            All bookings
          </Button>
        }
      />
      <DataTable
        caption="Recent bookings"
        columns={columns}
        rows={data?.items ?? []}
        getRowId={(b) => b.id}
        loading={pending && !data}
        refreshing={stale}
        error={error ? { message: errorMessage(error), onRetry: reload } : null}
        pageSize={PAGE_SIZE}
        manual={{ total: data?.total ?? 0, page, onPageChange: setPage }}
        onRowClick={(b) => onOpenBooking(b.id)}
        rowLabel={(b) => `Open booking ${b.bookingNumber} for ${b.customerName}`}
        empty={{ title: 'No bookings yet', description: 'Rental bookings made at the POS appear here, newest first.' }}
      />
    </Card>
  );
}
