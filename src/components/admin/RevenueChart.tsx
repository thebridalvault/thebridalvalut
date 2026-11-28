'use client';

import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts';
import type { NameType, ValueType } from 'recharts/types/component/DefaultTooltipContent';
import { useStore } from '@/components/settings/StoreProvider';
import { Button } from '@/components/ui/Button';
import type { IsoDay } from '@/lib/day';
import type { RevenueGroup } from '@/lib/reports';
import { duration } from '@/lib/motion';
import type { RevenueRow } from '@/services';

/*
 * Stacked columns: rentals (chart-1, cherry) and sales (chart-3, blue). This pair passes
 * the dataviz palette checks; cherry + near-black fails the chroma band. Recharts' own
 * animation is off (Framer Motion only); a 2px surface stroke is the gap between
 * segments; identity is carried by the legend and the tooltip, never colour alone.
 */

const SERIES = [
  { key: 'rentals', label: 'Rentals & fees', color: 'var(--chart-1)' },
  { key: 'sales', label: 'Sales', color: 'var(--chart-3)' },
] as const;

interface Point {
  key: IsoDay;
  label: string;
  rangeLabel: string;
  sales: number;
  rentals: number;
}

/**
 * Rows the server already grouped (Reports, D-203) are labelled by their bucket. Otherwise days
 * for ranges up to a month, and weeks (starting on the first day) beyond that (dashboard).
 */
function bucket(rows: RevenueRow[], day: (d: IsoDay, o?: Intl.DateTimeFormatOptions) => string, group?: RevenueGroup): Point[] {
  if (group === 'week' || group === 'month') {
    return rows.map((r) => ({
      key: r.day,
      label: group === 'month' ? day(r.day, { month: 'short', year: '2-digit' }) : day(r.day),
      rangeLabel: r.until && r.until !== r.day ? `${day(r.day)} – ${day(r.until)}` : day(r.day),
      sales: r.sales,
      rentals: r.rentals,
    }));
  }
  const weekly = !group && rows.length > 31;
  if (!weekly) {
    return rows.map((r) => ({ key: r.day, label: day(r.day, rows.length > 7 ? { day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric' }), rangeLabel: day(r.day, { weekday: 'long', day: 'numeric', month: 'long' }), sales: r.sales, rentals: r.rentals }));
  }
  const out: Point[] = [];
  for (let i = 0; i < rows.length; i += 7) {
    const chunk = rows.slice(i, i + 7);
    const first = chunk[0]!.day;
    const last = chunk[chunk.length - 1]!.day;
    out.push({
      key: first,
      label: day(first),
      rangeLabel: `${day(first)} – ${day(last)}`,
      sales: chunk.reduce((n, r) => n + r.sales, 0),
      rentals: chunk.reduce((n, r) => n + r.rentals, 0),
    });
  }
  return out;
}

function TooltipBody({ active, payload, money }: Pick<TooltipContentProps<ValueType, NameType>, 'active' | 'payload'> & { money: (minor: number) => string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload as Point;
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2 text-sm shadow-md">
      <p className="mb-1 text-xs text-fg-subtle">{p.rangeLabel}</p>
      <p className="mb-1 font-semibold tabular text-fg">{money(p.sales + p.rentals)}</p>
      {SERIES.map((s) => (
        <p key={s.key} className="flex items-center gap-2 text-fg-secondary">
          <span aria-hidden="true" className="inline-block h-0.5 w-3 rounded-full" style={{ background: s.color }} />
          <span className="font-medium tabular text-fg">{money(p[s.key])}</span>
          <span>{s.label}</span>
        </p>
      ))}
    </div>
  );
}

export function RevenueChart({ rows, refreshing, group }: { rows: RevenueRow[]; refreshing?: boolean; group?: RevenueGroup }) {
  const { money, day, settings } = useStore();
  const [asTable, setAsTable] = useState(false);
  const points = useMemo(() => bucket(rows, day, group), [rows, day, group]);
  const unit = group ?? (rows.length > 31 ? 'week' : 'day');
  const weekly = unit !== 'day';
  const minor = 10 ** (settings?.currencyMinorDigits ?? 2);
  const compact = useMemo(
    () => new Intl.NumberFormat(settings?.locale, { notation: 'compact', maximumFractionDigits: 1 }),
    [settings?.locale]
  );
  const peak = points.reduce<Point | null>((best, p) => (!best || p.sales + p.rentals > best.sales + best.rentals ? p : best), null);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-4 text-sm text-fg-secondary" aria-label="Legend">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span aria-hidden="true" className="inline-block size-3 rounded-sm" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
        <Button variant="ghost" size="sm" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
          {asTable ? 'Show chart' : 'Show as table'}
        </Button>
      </div>

      {asTable ? (
        <div className="max-h-80 overflow-y-auto rounded-md border border-line">
          <table className="w-full text-sm">
            <caption className="sr-only">Revenue by {unit}</caption>
            <thead className="sticky top-0 bg-surface-muted">
              <tr className="h-row border-b border-line-strong text-xs uppercase tracking-wide text-fg-secondary">
                <th scope="col" className="px-3 text-left font-semibold">{unit === 'month' ? 'Month' : weekly ? 'Week' : 'Day'}</th>
                {SERIES.map((s) => (
                  <th key={s.key} scope="col" className="px-3 text-right font-semibold">{s.label}</th>
                ))}
                <th scope="col" className="px-3 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.key} className="h-row border-b border-line last:border-b-0">
                  <th scope="row" className="px-3 text-left font-normal text-fg">{p.rangeLabel}</th>
                  <td className="px-3 text-right tabular">{money(p.rentals)}</td>
                  <td className="px-3 text-right tabular">{money(p.sales)}</td>
                  <td className="px-3 text-right font-medium tabular">{money(p.sales + p.rentals)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <motion.figure initial={{ opacity: 0 }} animate={{ opacity: refreshing ? 0.6 : 1 }} transition={{ duration: duration.fast }} className="m-0">
          <div className="h-64 w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={points} margin={{ top: 20, right: 8, bottom: 0, left: 0 }} barCategoryGap="20%" accessibilityLayer={false}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={{ stroke: 'var(--border)' }}
                  tick={{ fill: 'var(--text-subtle)', fontSize: 12 }}
                  interval="preserveStartEnd"
                  minTickGap={16}
                />
                <YAxis
                  width={52}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--text-subtle)', fontSize: 12 }}
                  tickFormatter={(v: number) => compact.format(v / minor)}
                />
                <Tooltip content={(props) => <TooltipBody {...props} money={money} />} cursor={{ fill: 'var(--surface-muted)' }} isAnimationActive={false} />
                <Bar dataKey="rentals" stackId="r" fill={SERIES[0].color} stroke="var(--surface)" strokeWidth={2} maxBarSize={24} isAnimationActive={false} />
                <Bar dataKey="sales" stackId="r" fill={SERIES[1].color} stroke="var(--surface)" strokeWidth={2} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <figcaption className="mt-2 text-sm text-fg-secondary">
            {peak && peak.sales + peak.rentals > 0 ? (
              <>
                Best {unit}: <span className="font-medium text-fg">{peak.rangeLabel}</span>, <span className="tabular">{money(peak.sales + peak.rentals)}</span>.
              </>
            ) : (
              'No revenue in this range.'
            )}
          </figcaption>
        </motion.figure>
      )}
    </div>
  );
}

