'use client';

import type { ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { DEPOSIT_OFFSET_METHOD } from '@/lib/booking-constants';
import { cn } from '@/lib/cn';
import { diffDays, type IsoDay } from '@/lib/day';
import { errorMessage, type PaymentDTO, type PaymentKind } from '@/services';

/* Building blocks shared by the booking and order drawers. */

export const PAYMENT_KIND_LABEL: Record<PaymentKind, string> = {
  sale: 'Sale',
  rental: 'Rental',
  deposit: 'Deposit taken',
  deposit_refund: 'Deposit refunded',
  refund: 'Refund',
  late_fee: 'Late fee',
  damage_charge: 'Damage charge',
  extension_fee: 'Extension fee',
};

export function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col gap-2 border-t border-line pt-4 first:border-t-0 first:pt-0', className)}>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-secondary">{title}</h3>
      {children}
    </section>
  );
}

/** Label/value rows. Values are right-aligned and tabular for money. */
export function Facts({ rows }: { rows: [label: ReactNode, value: ReactNode, emphasis?: boolean][] }) {
  return (
    <dl className="flex flex-col text-sm">
      {rows.map(([label, value, emphasis], i) => (
        <div key={i} className={cn('flex items-baseline justify-between gap-4 py-1', emphasis && 'font-semibold text-fg')}>
          <dt className={emphasis ? 'text-fg' : 'text-fg-secondary'}>{label}</dt>
          <dd className="text-right tabular text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DateRange({ start, end }: { start: IsoDay; end: IsoDay }) {
  const { day } = useStore();
  const days = diffDays(start, end) + 1;
  return (
    <span className="tabular">
      {day(start)} – {day(end)} <span className="text-fg-subtle">· {days} {days === 1 ? 'day' : 'days'}</span>
    </span>
  );
}

export function PaymentList({ payments }: { payments: PaymentDTO[] }) {
  const { instant } = useStore();
  if (payments.length === 0) return <p className="text-sm text-fg-subtle">No payments recorded yet.</p>;
  return (
    <ul className="flex flex-col divide-y divide-line text-sm">
      {payments.map((p) => (
        <li key={p.id} className="flex items-baseline justify-between gap-4 py-2">
          <span className="flex flex-col">
            <span className="text-fg">
              {/* D-151: deposit offsets move no cash; say what happened instead of naming a method. */}
              {p.method === DEPOSIT_OFFSET_METHOD ? (p.kind === 'deposit_refund' ? 'Kept from the deposit' : `${PAYMENT_KIND_LABEL[p.kind]} · paid from the deposit`) : `${PAYMENT_KIND_LABEL[p.kind]} · ${p.method}`}
              {p.reference && <span className="text-fg-subtle"> · {p.reference}</span>}
              {p.receiptNumber && <span className="text-fg-subtle tabular"> · {p.receiptNumber}</span>}
            </span>
            <span className="text-xs text-fg-subtle">
              {instant(p.at)} · {p.takenBy.name}
            </span>
          </span>
          <span className="tabular text-fg">
            {p.direction === 'out' && <span aria-hidden="true">−</span>}
            {p.direction === 'out' && <span className="sr-only">minus </span>}
            <StoreMoney amount={p.amount} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function DrawerLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="flex flex-col gap-6">
      <Skeleton shape="text" lines={2} />
      <Skeleton className="h-24 w-full" />
      <Skeleton shape="text" lines={4} />
    </div>
  );
}

export function DrawerError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <EmptyState
      tone="error"
      icon={<AlertCircle />}
      title="Couldn’t load the details"
      description={errorMessage(error)}
      action={<Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>}
    />
  );
}
