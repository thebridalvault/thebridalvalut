'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, AlertTriangle, CalendarX2, CheckCircle2, Clock, Wallet } from 'lucide-react';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pager } from '@/components/ui/Pager';
import { Skeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import type { DashboardAlert, DashboardDTO } from '@/services';

type Filter = 'all' | 'returns' | 'balance' | 'availability';
const PAGE_SIZE = 5;

const KIND: Record<DashboardAlert['kind'], { label: string; tone: BadgeTone; icon: ReactNode; filter: Exclude<Filter, 'all'> }> = {
  return_collision: { label: 'Clashes with next booking', tone: 'danger', icon: <AlertCircle />, filter: 'returns' },
  overdue: { label: 'Overdue', tone: 'danger', icon: <Clock />, filter: 'returns' },
  balance_due: { label: 'Unpaid balance', tone: 'warning', icon: <Wallet />, filter: 'balance' },
  no_availability: { label: 'Booked out 30 days', tone: 'info', icon: <CalendarX2 />, filter: 'availability' },
};

export interface AttentionCardProps {
  data: DashboardDTO | undefined;
  loading: boolean;
  error: { message: string; onRetry: () => void } | null;
  onOpenBooking: (id: string) => void;
}

function AlertRow({ alert, onOpenBooking }: { alert: DashboardAlert; onOpenBooking: (id: string) => void }) {
  const { day } = useStore();
  const router = useRouter();
  const meta = KIND[alert.kind];
  let title: ReactNode;
  let detail: ReactNode;
  let action: ReactNode;

  if (alert.kind === 'no_availability') {
    title = alert.product.name;
    detail = alert.freeFrom ? `No free unit until ${day(alert.freeFrom, { day: 'numeric', month: 'long' })}. Consider a second piece or a similar style.` : 'No free unit in the next 120 days.';
    action = (
      <Button size="sm" variant="ghost" onClick={() => router.push(`/admin/inventory/${alert.product.id}?tab=availability`)}>
        See availability
      </Button>
    );
  } else {
    const b = alert.booking;
    title = (
      <>
        {b.customerName} <span className="font-normal text-fg-subtle">· {b.firstItemName}</span>
      </>
    );
    if (alert.kind === 'return_collision') {
      detail = (
        <>
          {alert.productName} is {b.overdueDays} {b.overdueDays === 1 ? 'day' : 'days'} late. {alert.next.customerName} picks it up {day(alert.next.startDate, { weekday: 'long', day: 'numeric', month: 'short' })}. Swap the item, chase the return or move dates.
        </>
      );
    } else if (alert.kind === 'overdue') {
      detail = `Due back ${day(b.endDate, { weekday: 'short', day: 'numeric', month: 'short' })}, ${b.overdueDays} ${b.overdueDays === 1 ? 'day' : 'days'} late.`;
    } else {
      detail = (
        <>
          <StoreMoney amount={b.balanceDue} className="font-medium text-fg" /> to pay · {b.status === 'reserved' ? `pickup ${day(b.startDate, { weekday: 'short', day: 'numeric', month: 'short' })}` : 'already picked up'}
        </>
      );
    }
    action = (
      <Button size="sm" variant="ghost" onClick={() => onOpenBooking(b.id)} aria-label={`Details for ${b.customerName}, ${b.bookingNumber}`}>
        Details
      </Button>
    );
  }

  return (
    <li className="flex items-start gap-3 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Badge tone={meta.tone} icon={meta.icon} size="sm" className="self-start">
          {meta.label}
        </Badge>
        <p className="truncate text-sm font-medium text-fg">{title}</p>
        <p className="text-sm text-fg-secondary">{detail}</p>
      </div>
      <div className="shrink-0">{action}</div>
    </li>
  );
}

/** Overdue returns (collisions first), unpaid balances and booked-out products (D-89). */
export function AttentionCard({ data, loading, error, onOpenBooking }: AttentionCardProps) {
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);
  const alerts = data?.alerts ?? [];
  const count = (f: Filter) => (f === 'all' ? alerts.length : alerts.filter((a) => KIND[a.kind].filter === f).length);
  const shown = filter === 'all' ? alerts : alerts.filter((a) => KIND[a.kind].filter === filter);
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const visible = shown.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  let body: ReactNode;
  if (loading && !data) {
    body = (
      <div role="status" aria-busy="true" aria-label="Loading items that need attention" className="flex flex-col gap-4 py-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} shape="text" lines={3} />
        ))}
      </div>
    );
  } else if (error && !data) {
    body = <EmptyState tone="error" icon={<AlertTriangle />} title="Couldn’t load this list" description={error.message} action={<Button variant="outline" size="sm" onClick={error.onRetry}>Try again</Button>} />;
  } else if (shown.length === 0) {
    body = (
      <EmptyState
        icon={<CheckCircle2 />}
        title="All clear"
        description={filter === 'all' ? 'No overdue returns, unpaid balances or booked-out items.' : 'Nothing in this group right now.'}
      />
    );
  } else {
    body = (
      <>
        <ul className="flex flex-col divide-y divide-line">
          {visible.map((a) => (
            <AlertRow key={a.id} alert={a} onOpenBooking={onOpenBooking} />
          ))}
        </ul>
        <Pager label="Needs attention" page={safePage} pageSize={PAGE_SIZE} total={shown.length} onPageChange={setPage} />
      </>
    );
  }

  return (
    <Card padding="md" className="flex flex-col">
      <section id="needs-attention" aria-labelledby="needs-attention-title" className="flex scroll-mt-24 flex-col">
        <div id="needs-attention-title">
          <CardHeader eyebrow="Follow up" title="Needs attention" actions={data && alerts.length > 0 ? <Badge tone="dark">{alerts.length}</Badge> : undefined} />
        </div>
        <Tabs<Filter>
          label="Filter items that need attention"
          value={filter}
          onValueChange={(f) => {
            setFilter(f);
            setPage(1);
          }}
          items={[
            { value: 'all', label: 'All', count: data ? count('all') : undefined },
            { value: 'returns', label: 'Returns', count: data ? count('returns') : undefined },
            { value: 'balance', label: 'Unpaid', count: data ? count('balance') : undefined },
            { value: 'availability', label: 'Booked out', count: data ? count('availability') : undefined },
          ]}
        />
        <div className="flex flex-col gap-2 pt-1">{body}</div>
      </section>
    </Card>
  );
}
