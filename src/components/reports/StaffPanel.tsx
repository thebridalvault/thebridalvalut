'use client';

import { Banknote, Calculator, HandCoins, HandHelping, PackageCheck, Receipt, Trophy, UserX } from 'lucide-react';
import { KpiCard } from '@/components/admin/KpiCard';
import { reportKey } from '@/components/admin/prefetch';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Badge } from '@/components/ui/Badge';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { useQuery } from '@/hooks/useQuery';
import { changeBp, formatBp } from '@/lib/reports';
import { api, type StaffReportRow } from '@/services';
import type { ReportQuery } from '@/services/reports';
import { BarList, Delta, PanelError, PanelSkeleton, Refreshing, Summary } from './shared';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Staff performance (D-203, D-207): sales closed per person (the "Closed by" picked at checkout),
 * best closer first, then the front desk work: checkouts rung up, pickups, returns and money taken.
 */
export function StaffPanel({ query }: { query: ReportQuery }) {
  const { money, day, settings } = useStore();
  const locale = settings?.locale;
  const { data, error, stale, reload } = useQuery(reportKey('staff', query), () => api.reports.staff(query));

  if (!data) return error ? <PanelError error={error} onRetry={reload} what="staff performance" /> : <PanelSkeleton label="staff performance" />;
  const t = data.totals;
  const c = data.comparison;
  const closers = data.rows.filter((r) => r.closedOrders > 0 || (r.previousClosedValue ?? 0) > 0);
  const lead = data.rows[0]?.closedOrders ? data.rows[0] : undefined;
  const avg = t.closedOrders ? Math.round(t.closedValue / t.closedOrders) : 0;
  const prevAvg = c && (c.totals.closedOrders ? Math.round(c.totals.closedValue / c.totals.closedOrders) : 0);

  const pct = (bp: number | null) => (bp === null ? 'New' : `${bp > 0 ? '+' : bp < 0 ? '−' : ''}${formatBp(Math.abs(bp), locale, 0)}`);
  const change = (r: StaffReportRow) => (r.previousClosedValue === undefined ? '—' : pct(changeBp(r.closedValue, r.previousClosedValue)));

  const columns: DataTableColumn<StaffReportRow>[] = [
    { id: 'name', header: 'Name', sortValue: (r) => r.name, filterValue: (r) => r.name, cell: (r) => (
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{r.name}</span>
        <Badge size="sm">{r.role === 'admin' ? 'Admin' : 'Staff'}</Badge>
        {r.status !== 'active' && <Badge size="sm" tone="neutral">{r.status === 'invited' ? 'Invited' : 'Deactivated'}</Badge>}
      </span>
    ) },
    { id: 'value', header: 'Value closed', align: 'right', sortValue: (r) => r.closedValue, cell: (r) => <span className="font-medium"><StoreMoney amount={r.closedValue} /></span> },
    { id: 'closed', header: 'Orders closed', align: 'right', sortValue: (r) => r.closedOrders, cell: (r) => r.closedOrders },
    { id: 'sales', header: 'Sales', align: 'right', sortValue: (r) => r.closedSales, cell: (r) => r.closedSales },
    { id: 'rentals', header: 'Rentals', align: 'right', sortValue: (r) => r.closedRentals, cell: (r) => r.closedRentals },
    { id: 'avg', header: 'Avg order', align: 'right', sortValue: (r) => r.avgClosedValue, cell: (r) => (r.closedOrders ? <StoreMoney amount={r.avgClosedValue} /> : '—') },
    { id: 'share', header: 'Share', align: 'right', sortValue: (r) => r.closedShareBp, cell: (r) => (r.closedOrders ? formatBp(r.closedShareBp, locale, 0) : '—') },
    ...(c ? [{ id: 'change', header: 'Change', align: 'right' as const, sortValue: (r: StaffReportRow) => r.closedValue - (r.previousClosedValue ?? 0), cell: change }] : []),
    { id: 'orders', header: 'Rang up', align: 'right', sortValue: (r) => r.ordersHandled, cell: (r) => r.ordersHandled },
    { id: 'pickups', header: 'Pickups', align: 'right', sortValue: (r) => r.pickups, cell: (r) => r.pickups },
    { id: 'returns', header: 'Items checked in', align: 'right', sortValue: (r) => r.returns, cell: (r) => r.returns },
    { id: 'taken', header: 'Taken in', align: 'right', sortValue: (r) => r.takenIn, cell: (r) => <StoreMoney amount={r.takenIn} /> },
  ];

  const nothing = t.ordersHandled === 0 && t.pickups === 0 && t.returns === 0;
  const closing = lead
    ? `${lead.name} closed the most: ${money(lead.closedValue)} from ${plural(lead.closedOrders, 'order')}, ${formatBp(lead.closedShareBp, locale, 0)} of assigned sales. `
    : 'No sales were assigned to anyone. ';
  const team = `The team closed ${plural(t.closedOrders, 'order')} worth ${money(t.closedValue)}${t.unassignedOrders ? `; ${plural(t.unassignedOrders, 'order')} worth ${money(t.unassignedValue)} ${t.unassignedOrders === 1 ? 'wasn’t' : 'weren’t'} assigned.` : '.'}`;
  const desk = ` At the front desk: ${plural(t.ordersHandled, 'order')} rung up, ${plural(t.pickups, 'pickup')}, ${plural(t.returns, 'item')} checked in and ${money(t.takenIn)} taken.`;

  return (
    <Refreshing refreshing={stale}>
      <Summary title="Staff performance">{nothing ? `No orders, pickups or returns from ${day(data.from)} to ${day(data.to)}.` : closing + team + desk}</Summary>

      <section aria-labelledby="staff-closed" className="flex flex-col gap-2">
        <h3 id="staff-closed" className="text-sm font-medium text-fg-secondary">Sales closed</h3>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard label="Value closed" icon={<HandCoins />} value={<StoreMoney amount={t.closedValue} />} detail={<Delta current={t.closedValue} previous={c?.totals.closedValue} compare={c} />} />
          <KpiCard label="Orders closed" icon={<Trophy />} value={<span className="tabular">{t.closedOrders}</span>} detail={<Delta current={t.closedOrders} previous={c?.totals.closedOrders} compare={c} />} />
          <KpiCard label="Average order" icon={<Calculator />} value={<StoreMoney amount={avg} />} detail={<Delta current={avg} previous={prevAvg} compare={c} />} />
          <KpiCard
            label="Not assigned"
            icon={<UserX />}
            value={<span className="tabular">{t.unassignedOrders}</span>}
            detail={t.unassignedOrders ? `${money(t.unassignedValue)} with no “Closed by”` : 'Every order has a “Closed by”'}
          />
        </div>
      </section>

      <section aria-labelledby="staff-desk" className="flex flex-col gap-2">
        <h3 id="staff-desk" className="text-sm font-medium text-fg-secondary">Front desk</h3>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard label="Orders rung up" icon={<Receipt />} value={<span className="tabular">{t.ordersHandled}</span>} detail={<Delta current={t.ordersHandled} previous={c?.totals.ordersHandled} compare={c} />} />
          <KpiCard label="Pickups" icon={<HandHelping />} value={<span className="tabular">{t.pickups}</span>} detail={<Delta current={t.pickups} previous={c?.totals.pickups} compare={c} />} />
          <KpiCard label="Items checked in" icon={<PackageCheck />} value={<span className="tabular">{t.returns}</span>} detail={<Delta current={t.returns} previous={c?.totals.returns} compare={c} />} />
          <KpiCard label="Taken in" icon={<Banknote />} value={<StoreMoney amount={t.takenIn} />} detail={<Delta current={t.takenIn} previous={c?.totals.takenIn} compare={c} />} />
        </div>
      </section>

      <div className="flex flex-col gap-section">
        <Card padding="md">
          <CardHeader eyebrow="Sales closed" title="Top closers" />
          {closers.length ? (
            <div className="max-w-3xl">
              <BarList
                label="Value closed per person, best first"
                bars={closers.map((r, i) => ({
                  id: r.userId,
                  label: `${i + 1}. ${r.name}`,
                  value: r.closedValue,
                  display: money(r.closedValue),
                  detail: [
                    `${plural(r.closedOrders, 'order')} (${r.closedSales} sale, ${r.closedRentals} rental)`,
                    r.closedOrders ? `avg ${money(r.avgClosedValue)}` : null,
                    r.previousClosedValue === undefined ? null : r.previousClosedValue === 0 ? 'none in the compared period' : `${pct(changeBp(r.closedValue, r.previousClosedValue))} vs the compared period`,
                  ].filter(Boolean).join(' · '),
                }))}
              />
            </div>
          ) : (
            <p className="text-sm text-fg-secondary">No sales were assigned in this period. Pick “Closed by” at checkout to credit someone.</p>
          )}
        </Card>
        <Card padding="md">
          <CardHeader eyebrow="Team" title="Everyone" />
          <DataTable caption="Staff performance" columns={columns} rows={data.rows} getRowId={(r) => r.userId} refreshing={stale} pageSize={12} empty={{ title: 'No staff yet' }} />
        </Card>
      </div>
    </Refreshing>
  );
}
