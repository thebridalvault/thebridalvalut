'use client';

import Link from 'next/link';
import { Gauge, Package, ShoppingBag, Tags } from 'lucide-react';
import { KpiCard } from '@/components/admin/KpiCard';
import { reportKey } from '@/components/admin/prefetch';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { focusRing } from '@/components/ui/styles';
import { useQuery } from '@/hooks/useQuery';
import { cn } from '@/lib/cn';
import { formatBp } from '@/lib/reports';
import { api, type ItemReportRow } from '@/services';
import type { ReportQuery } from '@/services/reports';
import { BarList, Delta, PanelError, PanelSkeleton, Refreshing, Summary } from './shared';

const TOP = 5;

const ProductLink = ({ row }: { row: Pick<ItemReportRow, 'productId' | 'name'> }) => (
  <Link href={`/admin/inventory/${row.productId}`} className={cn('rounded-sm font-medium text-fg underline-offset-4 hover:underline', focusRing)}>
    {row.name}
  </Link>
);

/** Utilisation as a number with a small bar after it; the number is the information. */
function Utilisation({ bp, locale }: { bp: number; locale?: string }) {
  return (
    <span className="inline-flex items-center justify-end gap-2">
      <span className="tabular">{formatBp(bp, locale, 0)}</span>
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-surface-sunken" aria-hidden="true">
        <span className="block h-full bg-ink" style={{ width: `${bp / 100}%` }} />
      </span>
    </span>
  );
}

/**
 * Items (D-203): rentals by product and category, utilisation per item (unit-days out with a
 * customer ÷ unit-days in stock), and the best and least used pieces.
 */
export function ItemsPanel({ query }: { query: ReportQuery }) {
  const { money, day, settings } = useStore();
  const locale = settings?.locale;
  const { data, error, stale, reload } = useQuery(reportKey('items', query), () => api.reports.items(query));

  if (!data) return error ? <PanelError error={error} onRetry={reload} what="the items report" /> : <PanelSkeleton label="items" />;

  const t = data.totals;
  const c = data.comparison;
  const active = data.rows.filter((r) => r.status === 'active');
  const top = data.rows.filter((r) => r.revenue > 0).slice(0, TOP);
  // Least used: rentable pieces in stock, lowest utilisation first, then the least earned.
  const bottom = active
    .filter((r) => r.rentable && r.availableDays > 0)
    .sort((a, b) => a.utilisationBp - b.utilisationBp || a.revenue - b.revenue || a.name.localeCompare(b.name))
    .slice(0, TOP);
  const idle = active.filter((r) => r.rentable && r.rentedDays === 0).length;
  const busiest = [...data.categories].sort((a, b) => b.utilisationBp - a.utilisationBp)[0];

  const columns: DataTableColumn<ItemReportRow>[] = [
    { id: 'name', wrap: true, header: 'Product', sortValue: (r) => r.name, filterValue: (r) => `${r.name} ${r.sku} ${r.categoryName}`, cell: (r) => (
      <span className="flex flex-col">
        <ProductLink row={r} />
        <span className="text-xs text-fg-subtle tabular">
          {r.sku} · {r.categoryName}
          {r.status !== 'active' ? ` · ${r.status.replace('_', ' ')}` : ''}
        </span>
      </span>
    ) },
    { id: 'rentals', header: 'Rentals', align: 'right', sortValue: (r) => r.rentals, cell: (r) => (r.rentable ? r.rentals : '—') },
    { id: 'rentalRevenue', header: 'Rental value', align: 'right', sortValue: (r) => r.rentalRevenue, cell: (r) => (r.rentable ? <StoreMoney amount={r.rentalRevenue} /> : '—') },
    { id: 'utilisation', header: 'Utilisation', align: 'right', sortValue: (r) => (r.rentable ? r.utilisationBp : -1), cell: (r) => (r.rentable ? <Utilisation bp={r.utilisationBp} locale={locale} /> : '—') },
    { id: 'sold', header: 'Sold', align: 'right', sortValue: (r) => r.unitsSold, cell: (r) => (r.sellable ? r.unitsSold : '—') },
    { id: 'sales', header: 'Sales', align: 'right', sortValue: (r) => r.saleRevenue, cell: (r) => (r.sellable ? <StoreMoney amount={r.saleRevenue} /> : '—') },
    { id: 'revenue', header: 'Total', align: 'right', sortValue: (r) => r.revenue, cell: (r) => <StoreMoney amount={r.revenue} className="font-medium" /> },
  ];

  return (
    <Refreshing refreshing={stale}>
      <Summary title="Items">
        {t.rentals === 0 && t.unitsSold === 0 ? (
          `Nothing was rented or sold from ${day(data.from)} to ${day(data.to)}.`
        ) : (
          <>
            {t.rentals} {t.rentals === 1 ? 'rental' : 'rentals'} started, worth {money(t.rentalRevenue)}, and {t.unitsSold} {t.unitsSold === 1 ? 'piece' : 'pieces'} sold for {money(t.saleRevenue)}. Rental stock was out with customers {formatBp(t.utilisationBp, locale)} of the time
            {busiest && busiest.availableDays > 0 ? `; ${busiest.name} was the busiest category at ${formatBp(busiest.utilisationBp, locale, 0)}` : ''}.
            {top[0] && ` Top piece: ${top[0].name}, ${money(top[0].revenue)}.`}
            {idle > 0 && ` ${idle} rentable ${idle === 1 ? 'piece wasn’t' : 'pieces weren’t'} out at all.`}
          </>
        )}
      </Summary>

      <section aria-label="Item totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Rentals started" icon={<Package />} value={<span className="tabular">{t.rentals}</span>} detail={<Delta current={t.rentals} previous={c?.totals.rentals} compare={c} />} />
        <KpiCard label="Rental value booked" icon={<Tags />} value={<StoreMoney amount={t.rentalRevenue} />} detail={<Delta current={t.rentalRevenue} previous={c?.totals.rentalRevenue} compare={c} />} />
        <KpiCard label="Utilisation" icon={<Gauge />} value={<span className="tabular">{formatBp(t.utilisationBp, locale)}</span>} detail={c ? <Delta kind="points" current={t.utilisationBp} previous={c.totals.utilisationBp} compare={c} /> : 'Unit-days out ÷ unit-days in stock'} />
        <KpiCard label="Pieces sold" icon={<ShoppingBag />} value={<span className="tabular">{t.unitsSold}</span>} detail={<Delta current={t.unitsSold} previous={c?.totals.unitsSold} compare={c} />} />
      </section>

      <div className="grid gap-section lg:grid-cols-3">
        <Card padding="md">
          <CardHeader eyebrow="Utilisation" title="By category" />
          <BarList
            label="Utilisation by category"
            max={10_000}
            bars={data.categories
              .filter((x) => x.availableDays > 0)
              .map((x) => ({ id: x.categoryId, label: x.name, value: x.utilisationBp, display: formatBp(x.utilisationBp, locale, 0), detail: `${x.rentals} ${x.rentals === 1 ? 'rental' : 'rentals'} · ${money(x.rentalRevenue)}` }))}
          />
        </Card>
        <Card padding="md">
          <CardHeader eyebrow="Best" title="Top performers" />
          {top.length ? (
            <BarList label="Top performers by revenue" bars={top.map((r) => ({ id: r.productId, label: <ProductLink row={r} />, value: r.revenue, display: money(r.revenue), detail: `${r.rentals} ${r.rentals === 1 ? 'rental' : 'rentals'} · ${r.unitsSold} sold${r.rentable ? ` · ${formatBp(r.utilisationBp, locale, 0)} used` : ''}` }))} />
          ) : (
            <p className="text-sm text-fg-subtle">Nothing earned in this period.</p>
          )}
        </Card>
        <Card padding="md">
          <CardHeader eyebrow="Least used" title="Bottom performers" />
          {bottom.length ? (
            <BarList label="Least used rental pieces" max={10_000} bars={bottom.map((r) => ({ id: r.productId, label: <ProductLink row={r} />, value: r.utilisationBp, display: `${formatBp(r.utilisationBp, locale, 0)} used`, detail: `${r.rentals} ${r.rentals === 1 ? 'rental' : 'rentals'} · ${money(r.revenue)}` }))} />
          ) : (
            <p className="text-sm text-fg-subtle">No rentable pieces in stock.</p>
          )}
        </Card>
      </div>

      <Card padding="md">
        <CardHeader eyebrow="Items" title="Every piece" />
        <DataTable caption="Rentals and sales by product" columns={columns} rows={data.rows} getRowId={(r) => r.productId} refreshing={stale} searchable searchPlaceholder="Search name, SKU or category" pageSize={15} empty={{ title: 'No products yet' }} />
      </Card>
    </Refreshing>
  );
}
