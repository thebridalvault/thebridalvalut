'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, ChartColumn } from 'lucide-react';
import { StoreMoney } from '@/components/settings/StoreProvider';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { useQuery } from '@/hooks/useQuery';
import { api, errorMessage, type RevenueReport } from '@/services';
import { RevenueChart, preloadRevenueChart } from './LazyRevenueChart';
import { DEFAULT_REVENUE_RANGE, revenueKey } from './prefetch';

export const RANGES = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
] as const;
export type RangeValue = (typeof RANGES)[number]['value'];

/** Shared by the dashboard and Reports (same key), so switching between them reuses the cached series. */
export function useRevenue(range: RangeValue) {
  return useQuery<RevenueReport>(revenueKey(range), () => api.reports.revenue({ days: Number(range) }));
}

/** Revenue over time (D-78): net sales and rental takings, deposits excluded. */
export function RevenueCard() {
  const [range, setRange] = useState<RangeValue>(DEFAULT_REVENUE_RANGE);
  const { data, error, pending, stale, reload } = useRevenue(range);
  // Fetch the chart code alongside the data instead of after it.
  useEffect(() => void preloadRevenueChart(), []);

  return (
    <Card padding="md">
      <CardHeader
        eyebrow="Revenue"
        title={data ? <StoreMoney amount={data.totals.total} className="font-sans text-2xl font-semibold sm:text-3xl" /> : 'Revenue'}
        actions={<SegmentedControl label="Revenue range" options={[...RANGES]} value={range} onValueChange={setRange} />}
      />
      {data && (
        <p className="-mt-2 mb-4 text-sm text-fg-secondary">
          Last {range} days · rentals and fees <StoreMoney amount={data.totals.rentals} className="font-medium text-fg" /> · sales <StoreMoney amount={data.totals.sales} className="font-medium text-fg" />. Deposits are held, not counted.
        </p>
      )}
      {!data && (pending || !error) ? (
        <div role="status" aria-busy="true" aria-label="Loading revenue" className="flex flex-col gap-3">
          <Skeleton shape="text" className="w-64" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : error && !data ? (
        <EmptyState tone="error" icon={<AlertCircle />} title="Couldn’t load revenue" description={errorMessage(error)} action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>} />
      ) : data && data.totals.total === 0 && data.rows.every((r) => r.sales === 0 && r.rentals === 0) ? (
        <EmptyState icon={<ChartColumn />} title="No revenue in this range" description="Sales and rental payments show here as they’re taken at the POS." />
      ) : data ? (
        <RevenueChart rows={data.rows} refreshing={stale} />
      ) : null}
    </Card>
  );
}
