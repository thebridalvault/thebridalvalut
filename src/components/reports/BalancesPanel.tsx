'use client';

import Link from 'next/link';
import { Banknote, Wallet } from 'lucide-react';
import { KpiCard } from '@/components/admin/KpiCard';
import { reportKey } from '@/components/admin/prefetch';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { StatusPill } from '@/components/ui/StatusPill';
import { focusRing } from '@/components/ui/styles';
import { useQuery } from '@/hooks/useQuery';
import { cn } from '@/lib/cn';
import { api, type BookingSummary } from '@/services';
import { PanelError, PanelSkeleton, Refreshing, Summary } from './shared';

/** Booking number (link), customer and phone: the first column of every booking table here. */
export function bookingColumn(): DataTableColumn<BookingSummary> {
  return {
    id: 'booking',
    header: 'Booking',
    sortValue: (b) => b.bookingNumber,
    filterValue: (b) => `${b.bookingNumber} ${b.customerName} ${b.customerPhone ?? ''}`,
    cell: (b) => (
      <span className="flex flex-col">
        <Link href={`/admin/bookings/${b.id}`} className={cn('rounded-sm font-medium tabular text-fg underline-offset-4 hover:underline', focusRing)}>
          {b.bookingNumber}
        </Link>
        <span className="text-xs text-fg-subtle">
          {b.customerName}
          {b.customerPhone ? ` · ${b.customerPhone}` : ''}
        </span>
      </span>
    ),
  };
}

/** Balances owed and deposits held (D-203). A snapshot of today: the period doesn't apply. */
export function BalancesPanel() {
  const { money, day } = useStore();
  const { data, error, stale, reload } = useQuery(reportKey('balances'), () => api.reports.balances());

  if (!data) return error ? <PanelError error={error} onRetry={reload} what="balances" /> : <PanelSkeleton label="balances" />;
  const t = data.totals;
  const dates = (b: BookingSummary) => `${day(b.startDate)} – ${day(b.endDate)}`;

  const balanceColumns: DataTableColumn<BookingSummary>[] = [
    bookingColumn(),
    { id: 'status', header: 'Status', sortValue: (b) => b.status, cell: (b) => <StatusPill status={b.status} size="sm" /> },
    { id: 'dates', header: 'Dates', sortValue: (b) => b.startDate, cell: dates },
    { id: 'balance', header: 'Balance due', align: 'right', sortValue: (b) => b.balanceDue, cell: (b) => <StoreMoney amount={b.balanceDue} className="font-medium" /> },
  ];
  const depositColumns: DataTableColumn<BookingSummary>[] = [
    bookingColumn(),
    { id: 'status', header: 'Status', sortValue: (b) => b.status, cell: (b) => <StatusPill status={b.status} size="sm" /> },
    { id: 'return', header: 'Due back', sortValue: (b) => b.endDate, cell: (b) => day(b.endDate, { weekday: 'short', day: 'numeric', month: 'short' }) },
    { id: 'deposit', header: 'Deposit held', align: 'right', sortValue: (b) => b.depositHeld, cell: (b) => <StoreMoney amount={b.depositHeld} className="font-medium" /> },
  ];

  return (
    <Refreshing refreshing={stale}>
      <Summary title="Balances and deposits">
        As of today ({day(data.asOf, { day: 'numeric', month: 'short', year: 'numeric' })}), customers owe {money(t.balanceDue)} on {t.withBalance} {t.withBalance === 1 ? 'booking' : 'bookings'}, and the store holds {money(t.depositHeld)} in refundable deposits on {t.withDeposit}. The period above doesn’t change these figures.
      </Summary>

      <section aria-label="Balance totals" className="grid grid-cols-2 gap-3">
        <KpiCard label="Balances owed" icon={<Wallet />} value={<StoreMoney amount={t.balanceDue} />} detail={`${t.withBalance} ${t.withBalance === 1 ? 'booking' : 'bookings'} · paid at pickup or return`} />
        <KpiCard label="Deposits held" icon={<Banknote />} value={<StoreMoney amount={t.depositHeld} />} detail={`${t.withDeposit} ${t.withDeposit === 1 ? 'booking' : 'bookings'} · refundable, not revenue`} />
      </section>

      <div className="grid gap-section xl:grid-cols-2">
        <Card padding="md">
          <CardHeader eyebrow="Owed" title="Outstanding balances" />
          <DataTable caption="Bookings with a balance due" columns={balanceColumns} rows={data.balances} getRowId={(b) => b.id} refreshing={stale} searchable searchPlaceholder="Booking, name or phone" pageSize={10} initialSort={{ columnId: 'dates', direction: 'asc' }} empty={{ title: 'Nothing is owed', description: 'Every booking is paid up.' }} />
        </Card>
        <Card padding="md">
          <CardHeader eyebrow="Held" title="Deposits held" />
          <DataTable caption="Bookings with a deposit held" columns={depositColumns} rows={data.deposits} getRowId={(b) => b.id} refreshing={stale} searchable searchPlaceholder="Booking, name or phone" pageSize={10} initialSort={{ columnId: 'return', direction: 'asc' }} empty={{ title: 'No deposits held', description: 'Deposits are taken at pickup and refunded at return.' }} />
        </Card>
      </div>
    </Refreshing>
  );
}
