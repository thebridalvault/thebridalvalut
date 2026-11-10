'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, ChartColumn, Download } from 'lucide-react';
import { KpiCard } from '@/components/admin/KpiCard';
import { PageHeader } from '@/components/admin/PageHeader';
import { RANGES, useRevenue, type RangeValue } from '@/components/admin/RevenueCard';
import { RevenueChart, preloadRevenueChart } from '@/components/admin/LazyRevenueChart';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { errorMessage, type RevenueRow } from '@/services';

/** AD-09, first report: revenue (D-78). Sales, rentals, deposits, utilisation and overdue reports follow in Phase 9. */
export function Reports() {
  const { day } = useStore();
  const [range, setRange] = useState<RangeValue>('30');
  const { data, error, pending, stale, reload } = useRevenue(range);
  useEffect(() => void preloadRevenueChart(), []);
  const days = Number(range);
  const empty = data && data.rows.every((r) => r.sales === 0 && r.rentals === 0);

  const columns: DataTableColumn<RevenueRow>[] = [
    { id: 'day', header: 'Day', sortValue: (r) => r.day, cell: (r) => day(r.day, { weekday: 'short', day: 'numeric', month: 'short' }) },
    { id: 'rentals', header: 'Rentals & fees', align: 'right', sortValue: (r) => r.rentals, cell: (r) => <StoreMoney amount={r.rentals} /> },
    { id: 'sales', header: 'Sales', align: 'right', sortValue: (r) => r.sales, cell: (r) => <StoreMoney amount={r.sales} /> },
    { id: 'total', header: 'Total', align: 'right', sortValue: (r) => r.sales + r.rentals, cell: (r) => <StoreMoney amount={r.sales + r.rentals} className="font-medium" /> },
  ];

  return (
    <>
      <PageHeader
        title="Reports"
        description="Revenue is money taken for sales, rentals and fees, minus refunds. Deposits are held, not counted."
        actions={
          <>
            <SegmentedControl label="Report range" options={[...RANGES]} value={range} onValueChange={setRange} />
            <Button variant="outline" size="sm" leftIcon={<Download className="size-4" />} disabled disabledReason="CSV export arrives with the full reports in Phase 9.">
              Download CSV
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-section">
        <Alert tone="info" title="More reports are on the way">
          Rentals, payments, deposits held, utilisation and overdue reports arrive in Phase 9.
        </Alert>

        <section aria-label="Revenue totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard label="Revenue" icon={<ChartColumn />} loading={!data} value={data && <StoreMoney amount={data.totals.total} />} detail={`Last ${days} days`} />
          <KpiCard label="Rentals & fees" icon={<ChartColumn />} loading={!data} value={data && <StoreMoney amount={data.totals.rentals} />} detail={data && data.totals.total > 0 ? `${Math.round((data.totals.rentals / data.totals.total) * 100)}% of revenue` : '—'} />
          <KpiCard label="Sales" icon={<ChartColumn />} loading={!data} value={data && <StoreMoney amount={data.totals.sales} />} detail={data && data.totals.total > 0 ? `${Math.round((data.totals.sales / data.totals.total) * 100)}% of revenue` : '—'} />
          <KpiCard label="Average per day" icon={<ChartColumn />} loading={!data} value={data && <StoreMoney amount={Math.round(data.totals.total / days)} />} detail="Including quiet days" />
        </section>

        <Card padding="md">
          <CardHeader eyebrow="Revenue" title="Over time" />
          {!data && (pending || !error) ? (
            <div role="status" aria-busy="true" aria-label="Loading revenue">
              <Skeleton className="h-64 w-full" />
            </div>
          ) : error && !data ? (
            <EmptyState tone="error" icon={<AlertCircle />} title="Couldn’t load revenue" description={errorMessage(error)} action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>} />
          ) : empty ? (
            <EmptyState icon={<ChartColumn />} title="No revenue in this range" description="Try a longer range, or check back after the first sale." />
          ) : data ? (
            <RevenueChart rows={data.rows} refreshing={stale} />
          ) : null}
        </Card>

        <Card padding="md">
          <CardHeader eyebrow="Revenue" title="By day" />
          <DataTable
            caption="Revenue by day"
            columns={columns}
            rows={data ? [...data.rows].reverse() : []}
            getRowId={(r) => r.day}
            loading={!data && !error}
            error={error && !data ? { message: errorMessage(error), onRetry: reload } : null}
            pageSize={10}
            empty={{ title: 'No days in this range' }}
          />
        </Card>
      </div>
    </>
  );
}
