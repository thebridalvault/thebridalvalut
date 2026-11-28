'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { StatusPill } from '@/components/ui/StatusPill';
import { focusRing } from '@/components/ui/styles';
import { useQuery } from '@/hooks/useQuery';
import { cn } from '@/lib/cn';
import { api, type OrderStatus } from '@/services';
import { DateRange, DrawerError, DrawerLoading, Facts, PaymentList, Section } from './DetailParts';
import { usePaths } from '@/components/shells/paths';

export const ORDER_STATUS: Record<OrderStatus, { label: string; tone: BadgeTone }> = {
  paid: { label: 'Paid', tone: 'success' },
  partially_paid: { label: 'Part paid', tone: 'warning' },
  open: { label: 'Unpaid', tone: 'warning' },
  void: { label: 'Void', tone: 'neutral' },
};

/** Read-only order summary, opened from global search (P-04 arrives in Phase 5). */
export function OrderDrawer({ orderId, onClose }: { orderId: string | null; onClose: () => void }) {
  const paths = usePaths();
  const { data, error, loading, reload } = useQuery(orderId ? `order:${orderId}` : null, () => api.orders.get(orderId!));
  const { instant } = useStore();
  const current = data && data.order.id === orderId ? data : undefined;
  const o = current?.order;
  const status = o ? ORDER_STATUS[o.status] : null;

  return (
    <Drawer
      open={orderId !== null}
      onOpenChange={(open) => !open && onClose()}
      title={o ? `${o.kind === 'sale' ? 'Invoice' : 'Booking'} ${o.number}` : 'Order'}
      description={o ? `${o.customer?.name ?? 'Walk-in customer'} · ${instant(o.createdAt)}` : undefined}
      footer={
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      {loading && !current ? (
        <DrawerLoading label="Loading order" />
      ) : error && !current ? (
        <DrawerError error={error} onRetry={reload} />
      ) : o && status ? (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={status.tone}>{status.label}</Badge>
            <span className="text-sm text-fg-subtle">Taken by {o.createdBy.name}</span>
            <span className="text-sm text-fg-subtle">· {o.salesStaff ? `Closed by ${o.salesStaff.name}` : 'Closed by: not assigned'}</span>
          </div>

          {o.saleLines.length > 0 && (
            <Section title="Sold">
              <ul className="flex flex-col divide-y divide-line text-sm">
                {o.saleLines.map((l, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-4 py-2">
                    <span className="text-fg">
                      {l.name}
                      {l.qty > 1 && <span className="text-fg-secondary"> × {l.qty}</span>}
                    </span>
                    <StoreMoney amount={l.unitPrice * l.qty - l.discount} />
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {current.bookings.length > 0 && (
            <Section title="Rentals">
              <ul className="flex flex-col divide-y divide-line text-sm">
                {current.bookings.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="flex flex-col">
                      <span className="text-fg">
                        {b.firstItemName}
                        {b.itemCount > 1 && <span className="text-fg-secondary"> + {b.itemCount - 1} more</span>}
                      </span>
                      <span className="text-fg-secondary">
                        <DateRange start={b.startDate} end={b.endDate} />
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <StatusPill status={b.status} size="sm" />
                      <Link href={paths.booking(b.id)} onClick={onClose} className={cn('rounded-sm text-sm font-medium text-fg underline underline-offset-4', focusRing)}>
                        Open booking
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Totals">
            <Facts
              rows={[
                ['Total', <StoreMoney key="t" amount={o.totals.total} />],
                ['Paid', <StoreMoney key="p" amount={o.paid} />],
                ...(o.totals.depositDue > 0 ? [['Deposit held', <StoreMoney key="d" amount={o.depositHeld} />] as [string, ReactNode]] : []),
                ['Balance due', <StoreMoney key="b" amount={o.balanceDue} />, true],
              ]}
            />
          </Section>

          <Section title="Payments">
            <PaymentList payments={current.payments} />
          </Section>
        </div>
      ) : null}
    </Drawer>
  );
}
