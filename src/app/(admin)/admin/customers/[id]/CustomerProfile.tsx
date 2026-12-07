'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, ArrowDownToLine, ArrowUpFromLine, CalendarHeart } from 'lucide-react';
import { Breadcrumbs } from '@/components/admin/Breadcrumbs';
import { DateRange } from '@/components/admin/DetailParts';
import { CustomerProfileSkeleton } from '@/components/admin/PageSkeletons';
import { OverdueBadge, PaymentStatus } from '@/components/bookings/shared';
import { DuplicatesCard } from '@/components/customers/DuplicatesCard';
import { ContactCard, CustomerNotesCard, IdProofsCard, MeasurementsCard } from '@/components/customers/ProfileCards';
import { WhatsAppCard } from '@/components/customers/WhatsAppCard';
import { customerKey } from '@/components/customers/shared';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusPill } from '@/components/ui/StatusPill';
import { focusRing } from '@/components/ui/styles';
import { useQuery } from '@/hooks/useQuery';
import { useStoreToday } from '@/hooks/useStoreToday';
import { cn } from '@/lib/cn';
import { api, errorMessage, isApiError, type BookingSummary } from '@/services';
import { usePaths } from '@/components/shells/paths';

/** AD-12 detail / P-14 (Phase 7): one customer's details, measurements, ID proofs and history. */
export function CustomerProfile({ id }: { id: string }) {
  const paths = usePaths();
  const router = useRouter();
  const store = useStore();
  const { day, instant } = store;
  const today = useStoreToday(store.settings?.timezone);
  const q = useQuery(customerKey(id), () => api.customers.get(id));
  const p = q.data && q.data.customer.id === id ? q.data : undefined;

  if (!p) {
    if (q.error && !q.pending) {
      const missing = isApiError(q.error, 'NOT_FOUND');
      return (
        <>
          <Breadcrumbs items={[{ label: 'Customers', href: paths.customers }, { label: missing ? 'Not found' : 'Customer' }]} />
          <EmptyState
            tone="error"
            size="comfortable"
            icon={<AlertCircle />}
            title={missing ? 'This customer doesn’t exist' : 'Couldn’t load the customer'}
            description={missing ? 'The link may be wrong, or the record was merged or removed.' : errorMessage(q.error)}
            action={missing ? <ButtonLink href={paths.customers} variant="outline" size="sm">All customers</ButtonLink> : <Button variant="outline" size="sm" onClick={q.reload}>Try again</Button>}
          />
        </>
      );
    }
    return <CustomerProfileSkeleton />;
  }

  const c = p.customer;
  // Upcoming events: what this customer has coming (D-155): reserved pickups and items due back.
  const upcoming = p.bookings
    .filter((b) => (b.status === 'reserved' || b.status === 'picked_up') && (!today || b.endDate >= today || b.status === 'picked_up'))
    .sort((a, b) => (a.status === 'picked_up' ? a.endDate : a.startDate).localeCompare(b.status === 'picked_up' ? b.endDate : b.startDate));

  const columns: DataTableColumn<BookingSummary>[] = [
    { id: 'booking', header: 'Booking', cell: (b) => <span className="whitespace-nowrap font-medium tabular">{b.bookingNumber}</span>, sortValue: (b) => b.bookingNumber },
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
    { id: 'dates', header: 'Dates', cell: (b) => <DateRange start={b.startDate} end={b.endDate} />, sortValue: (b) => b.startDate },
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
  ];

  return (
    <>
      <Breadcrumbs items={[{ label: 'Customers', href: paths.customers }, { label: c.name }]} />
      <header className="mb-6 flex flex-col gap-1">
        <h1 className="font-display text-display-md font-medium text-fg">{c.name}</h1>
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-fg-secondary">
          {c.phone && <span className="tabular">{c.phone}</span>}
          {c.email && <span>{c.email}</span>}
          <span className="text-fg-subtle">Customer since {instant(p.createdAt, { month: 'long', year: 'numeric' })}</span>
        </p>
      </header>

      <dl className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total spend" value={<StoreMoney amount={p.totalSpend} />} hint="Sales, rentals and fees, after refunds. Deposits not included." />
        <Stat label="Bookings" value={String(p.bookings.length)} hint={`${p.orders.length} ${p.orders.length === 1 ? 'order' : 'orders'} in all`} />
        <Stat label="Deposit held" value={<StoreMoney amount={p.depositHeld} />} />
        <Stat label="Balance due" value={<StoreMoney amount={p.balanceDue} />} />
      </dl>

      <div className="mb-6">
        <DuplicatesCard customer={c} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card padding="md">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-fg">
              <CalendarHeart className="size-4" aria-hidden="true" />
              Upcoming
            </h2>
            {upcoming.length === 0 ? (
              <p className="text-sm text-fg-subtle">Nothing booked ahead.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-line text-sm">
                {upcoming.map((b) => {
                  const out = b.status === 'picked_up';
                  const Icon = out ? ArrowDownToLine : ArrowUpFromLine;
                  return (
                    <li key={b.id}>
                      <Link href={paths.booking(b.id)} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 rounded-sm py-2 hover:bg-surface-muted', focusRing)}>
                        <Icon className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
                        <span className="min-w-32 font-medium tabular text-fg">{out ? 'Due back' : 'Pickup'} {day(out ? b.endDate : b.startDate, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                        <span className="flex-1 text-fg-secondary">
                          {b.firstItemName}
                          {b.itemCount > 1 && ` + ${b.itemCount - 1}`}
                        </span>
                        <OverdueBadge days={b.overdueDays} size="sm" />
                        <span className="text-xs tabular text-fg-subtle">{b.bookingNumber}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <section aria-labelledby="history-title" className="flex flex-col gap-2">
            <h2 id="history-title" className="text-sm font-semibold text-fg">
              Booking history
            </h2>
            <DataTable
              caption={`Bookings for ${c.name}`}
              columns={columns}
              rows={p.bookings}
              getRowId={(b) => b.id}
              pageSize={10}
              onRowClick={(b) => router.push(paths.booking(b.id))}
              rowLabel={(b) => `Open booking ${b.bookingNumber}`}
              empty={{ title: 'No bookings yet', description: 'Rentals for this customer will appear here.' }}
            />
          </section>
        </div>

        <aside className="flex flex-col gap-6" aria-label="Customer details">
          <ContactCard key={`contact-${c.name}-${c.phone}-${c.email}`} profile={p} />
          <WhatsAppCard profile={p} />
          {today && <MeasurementsCard profile={p} today={today} />}
          <IdProofsCard profile={p} />
          <CustomerNotesCard profile={p} />
        </aside>
      </div>
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-4">
      <dt className="text-xs font-medium uppercase tracking-wide text-fg-secondary">{label}</dt>
      <dd className="text-xl font-semibold tabular text-fg">{value}</dd>
      {hint && <dd className="text-xs text-fg-subtle">{hint}</dd>}
    </div>
  );
}
