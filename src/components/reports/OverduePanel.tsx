'use client';

import { AlarmClock, Banknote, CalendarX2, Undo2 } from 'lucide-react';
import { KpiCard } from '@/components/admin/KpiCard';
import { reportKey } from '@/components/admin/prefetch';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { useQuery } from '@/hooks/useQuery';
import { api, type OverdueRow } from '@/services';
import type { ReportQuery } from '@/services/reports';
import { bookingColumn } from './BalancesPanel';
import { Delta, PanelError, PanelSkeleton, Refreshing, Summary } from './shared';

/** Overdue returns now, and late fees in the period (D-147, D-151, D-203). */
export function OverduePanel({ query }: { query: ReportQuery }) {
  const { money, day } = useStore();
  const { data, error, stale, reload } = useQuery(reportKey('overdue', query), () => api.reports.overdue(query));

  if (!data) return error ? <PanelError error={error} onRetry={reload} what="overdue returns" /> : <PanelSkeleton label="overdue returns" />;
  const f = data.lateFees;
  const c = data.comparison;
  const accrued = data.overdue.reduce((n, o) => n + o.lateFeeSoFar, 0);
  const booking = bookingColumn();

  const columns: DataTableColumn<OverdueRow>[] = [
    { ...booking, sortValue: (o) => o.booking.bookingNumber, filterValue: (o) => booking.filterValue!(o.booking), cell: (o) => booking.cell(o.booking) },
    { id: 'item', wrap: true, header: 'Items', cell: (o) => `${o.booking.firstItemName}${o.booking.itemCount > 1 ? ` + ${o.booking.itemCount - 1} more` : ''}` },
    { id: 'due', header: 'Due back', sortValue: (o) => o.dueDate, cell: (o) => day(o.dueDate, { weekday: 'short', day: 'numeric', month: 'short' }) },
    { id: 'late', header: 'Days late', align: 'right', sortValue: (o) => o.daysLate, cell: (o) => <span className="font-medium tabular">{o.daysLate}</span> },
    { id: 'fee', header: 'Late fee so far', align: 'right', sortValue: (o) => o.lateFeeSoFar, cell: (o) => <StoreMoney amount={o.lateFeeSoFar} /> },
    { id: 'deposit', header: 'Deposit held', align: 'right', sortValue: (o) => o.booking.depositHeld, cell: (o) => <StoreMoney amount={o.booking.depositHeld} /> },
  ];

  return (
    <Refreshing refreshing={stale}>
      <Summary title="Overdue returns and late fees">
        {data.overdue.length === 0 ? 'Nothing is overdue today.' : `${data.overdue.length} ${data.overdue.length === 1 ? 'booking is' : 'bookings are'} overdue today, the longest by ${data.overdue[0]!.daysLate} ${data.overdue[0]!.daysLate === 1 ? 'day' : 'days'}; late fees on them come to ${money(accrued)} so far.`}{' '}
        From {day(data.from)} to {day(data.to)}, {f.lateReturns} {f.lateReturns === 1 ? 'item came' : 'items came'} back late and {money(f.collected)} in late fees was collected{f.fromDeposit > 0 ? `, ${money(f.fromDeposit)} of it from deposits` : ''}.
      </Summary>

      <section aria-label="Overdue totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Overdue now" icon={<AlarmClock />} value={<span className="tabular">{data.overdue.length}</span>} attention={data.overdue.length > 0 ? 'Needs follow-up' : undefined} detail="Bookings past their return date" />
        <KpiCard label="Late fees so far" icon={<CalendarX2 />} value={<StoreMoney amount={accrued} />} detail="On overdue bookings, if returned today" />
        <KpiCard label="Late fees collected" icon={<Banknote />} value={<StoreMoney amount={f.collected} />} detail={<Delta current={f.collected} previous={c?.lateFees.collected} compare={c} />} />
        <KpiCard label="Late returns" icon={<Undo2 />} value={<span className="tabular">{f.lateReturns}</span>} detail={<Delta current={f.lateReturns} previous={c?.lateFees.lateReturns} compare={c} invert />} />
      </section>

      <Card padding="md">
        <CardHeader eyebrow="Today" title="Overdue returns" />
        <DataTable caption="Overdue bookings, longest first" columns={columns} rows={data.overdue} getRowId={(o) => o.booking.id} refreshing={stale} searchable searchPlaceholder="Booking, name or phone" pageSize={10} initialSort={{ columnId: 'late', direction: 'desc' }} empty={{ title: 'Nothing overdue', description: 'Every item out is still within its dates.' }} />
      </Card>
    </Refreshing>
  );
}
