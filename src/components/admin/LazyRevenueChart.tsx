'use client';

import { lazyComponent } from '@/components/lazy';
import { Skeleton } from '@/components/ui/Skeleton';

/*
 * recharts is ~105 KB gzipped, so the chart is its own chunk, fetched in parallel with the
 * revenue data instead of blocking the page (D-94). The placeholder matches the chart's
 * height so nothing shifts when it arrives.
 */
function ChartPlaceholder() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading chart" className="flex flex-col gap-3">
      <Skeleton shape="text" className="w-48" />
      <Skeleton className="h-64 w-full" />
      <Skeleton shape="text" className="w-64" />
    </div>
  );
}

export const RevenueChart = lazyComponent(() => import('./RevenueChart').then((m) => m.RevenueChart), ChartPlaceholder);

/** Starts downloading the chart code early (on mount or nav hover), in parallel with the data. */
export const preloadRevenueChart = RevenueChart.preload;
