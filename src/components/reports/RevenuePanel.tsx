'use client';

import { useEffect } from 'react';
import { ChartColumn } from 'lucide-react';
import { KpiCard } from '@/components/admin/KpiCard';
import { RevenueChart, preloadRevenueChart } from '@/components/admin/LazyRevenueChart';
import { reportKey } from '@/components/admin/prefetch';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useQuery } from '@/hooks/useQuery';
import { changeBp, formatBp, periodDays, type RevenueGroup } from '@/lib/reports';
import { api, errorMessage, type RevenueRow } from '@/services';
import type { ReportQuery } from '@/services/reports';
import { Delta, PanelError, PanelSkeleton, Refreshing, share, Summary } from './shared';

const GROUPS: { value: RevenueGroup; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];

type Row = RevenueRow & { previous?: RevenueRow };

/** Revenue (D-78, D-203): money taken, sales vs rentals, by day, week or month, against the comparison. */
export function RevenuePanel({ query, group, onGroupChange }: { query: ReportQuery; group: RevenueGroup; onGroupChange: (g: RevenueGroup) => void }) {
  const { money, day, settings } = useStore();
  const q = { ...query, group };
  const { data, error, stale, reload } = useQuery(reportKey('revenue', q), () => api.reports.revenue(q));
  useEffect(() => void preloadRevenueChart(), []);

  if (!data) return error ? <PanelError error={error} onRetry={reload} what="revenue" /> : <PanelSkeleton label="revenue" />;

  const t = data.totals;
  const c = data.comparison;
  const days = periodDays(data);
  const empty = data.rows.every((r) => r.sales === 0 && r.rentals === 0);
  const best = data.rows.reduce<RevenueRow | null>((m, r) => (!m || r.sales + r.rentals > m.sales + m.rentals ? r : m), null);
  const change = c ? changeBp(t.total, c.totals.total) : null;
  const rows: Row[] = data.rows.map((r, i) => ({ ...r, previous: c?.rows[i] }));
  const label = (r: RevenueRow) =>
    group === 'month' ? day(r.day, { month: 'long', year: 'numeric' }) : r.until && r.until !== r.day ? `${day(r.day)} – ${day(r.until)}` : day(r.day, { weekday: 'short', day: 'numeric', month: 'short' });

  const columns: DataTableColumn<Row>[] = [
    { id: 'day', header: group === 'month' ? 'Month' : group === 'week' ? 'Week' : 'Day', sortValue: (r) => r.day, cell: label },
    { id: 'rentals', header: 'Rentals & fees', align: 'right', sortValue: (r) => r.rentals, cell: (r) => <StoreMoney amount={r.rentals} /> },
    { id: 'sales', header: 'Sales', align: 'right', sortValue: (r) => r.sales, cell: (r) => <StoreMoney amount={r.sales} /> },
    { id: 'total', header: 'Total', align: 'right', sortValue: (r) => r.sales + r.rentals, cell: (r) => <StoreMoney amount={r.sales + r.rentals} className="font-medium" /> },
    ...(c
      ? [
          { id: 'previous', header: 'Compared', align: 'right' as const, sortValue: (r: Row) => (r.previous ? r.previous.sales + r.previous.rentals : -1), cell: (r: Row) => (r.previous ? <StoreMoney amount={r.previous.sales + r.previous.rentals} /> : '—') },
          {
            id: 'change',
            header: 'Change',
            align: 'right' as const,
            cell: (r: Row) => {
              const bp = r.previous ? changeBp(r.sales + r.rentals, r.previous.sales + r.previous.rentals) : null;
              return bp === null ? '—' : `${bp > 0 ? '+' : bp < 0 ? '−' : ''}${formatBp(Math.abs(bp), settings?.locale)}`;
            },
          },
        ]
      : []),
  ];

  return (
    <Refreshing refreshing={stale}>
      <Summary title="Revenue">
        {empty ? (
          'No money was taken in this period.'
        ) : (
          <>
            <span className="font-medium text-fg">{money(t.total)}</span> taken from {day(data.from)} to {day(data.to, { day: 'numeric', month: 'short', year: 'numeric' })}: {money(t.rentals)} from rentals and fees ({share(t.rentals, t.total, settings?.locale)}) and {money(t.sales)} from sales.
            {c && change !== null && ` That is ${change >= 0 ? 'up' : 'down'} ${formatBp(Math.abs(change), settings?.locale)} on ${day(c.from)} – ${day(c.to)}.`}
            {best && ` Best ${group}: ${label(best)}, ${money(best.sales + best.rentals)}.`}
          </>
        )}
      </Summary>

      <section aria-label="Revenue totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Revenue" icon={<ChartColumn />} value={<StoreMoney amount={t.total} />} detail={<Delta current={t.total} previous={c?.totals.total} compare={c} />} />
        <KpiCard label="Rentals & fees" icon={<ChartColumn />} value={<StoreMoney amount={t.rentals} />} detail={<Delta current={t.rentals} previous={c?.totals.rentals} compare={c} />} />
        <KpiCard label="Sales" icon={<ChartColumn />} value={<StoreMoney amount={t.sales} />} detail={<Delta current={t.sales} previous={c?.totals.sales} compare={c} />} />
        <KpiCard label="Average per day" icon={<ChartColumn />} value={<StoreMoney amount={Math.round(t.total / days)} />} detail={c ? <Delta current={Math.round(t.total / days)} previous={Math.round(c.totals.total / periodDays(c))} compare={c} /> : 'Including quiet days'} />
      </section>

      <Card padding="md">
        <CardHeader eyebrow="Revenue" title="Over time" actions={<SegmentedControl label="Group by" options={GROUPS} value={group} onValueChange={onGroupChange} />} />
        {empty ? <EmptyState icon={<ChartColumn />} title="No revenue in this period" description="Try a longer period, or check back after the next sale." /> : <RevenueChart rows={data.rows} group={group} refreshing={stale} />}
      </Card>

      <Card padding="md">
        <CardHeader eyebrow="Revenue" title={`By ${group}`} />
        <DataTable
          caption={`Revenue by ${group}`}
          columns={columns}
          rows={[...rows].reverse()}
          getRowId={(r) => r.day}
          refreshing={stale}
          error={error && !data ? { message: errorMessage(error), onRetry: reload } : null}
          pageSize={12}
          empty={{ title: 'Nothing in this period' }}
        />
      </Card>
    </Refreshing>
  );
}
