'use client';

import { AlertTriangle, Phone } from 'lucide-react';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Badge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { StatusPill } from '@/components/ui/StatusPill';
import { focusRing } from '@/components/ui/styles';
import { useQuery } from '@/hooks/useQuery';
import { cn } from '@/lib/cn';
import { diffDays } from '@/lib/day';
import { api } from '@/services';
import { DateRange, DrawerError, DrawerLoading, Facts, PaymentList, Section } from './DetailParts';
import { usePaths } from '@/components/shells/paths';

export interface BookingDrawerProps {
  bookingId: string | null;
  onClose: () => void;
  /** Store-local today, to label overdue days. */
  today?: string;
}

/** Read-only booking summary (P-07 subset). Actions are on the booking page (Phase 7, D-141). */
export function BookingDrawer({ bookingId, onClose, today }: BookingDrawerProps) {
  const paths = usePaths();
  const { data, error, loading, reload } = useQuery(bookingId ? `booking:${bookingId}` : null, () => api.bookings.get(bookingId!));
  const { day } = useStore();
  const current = data && data.booking.id === bookingId ? data : undefined;
  const b = current?.booking;
  const lastEnd = b?.lines.reduce((m, l) => (l.endDate > m ? l.endDate : m), '') ?? '';
  const overdueDays = b?.status === 'picked_up' && today && lastEnd < today ? diffDays(lastEnd, today) : 0;
  const action = b?.status === 'reserved' ? 'Start pickup' : b?.status === 'picked_up' ? 'Process return' : b?.status === 'returned' ? 'Mark cleaned' : 'Open booking';

  return (
    <Drawer
      open={bookingId !== null}
      onOpenChange={(open) => !open && onClose()}
      title={b ? `Booking ${b.bookingNumber}` : 'Booking'}
      description={b ? `${b.customer.name} · ${b.lines.length} ${b.lines.length === 1 ? 'item' : 'items'}` : undefined}
      footer={
        <>
          {b && (
            <ButtonLink href={paths.booking(b.id)} variant="dark" size="sm" className="mr-auto" onClick={onClose}>
              {action}
            </ButtonLink>
          )}
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      {loading && !current ? (
        <DrawerLoading label="Loading booking" />
      ) : error && !current ? (
        <DrawerError error={error} onRetry={reload} />
      ) : b ? (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status={b.status} />
            {overdueDays > 0 && (
              <Badge tone="danger" icon={<AlertTriangle />}>
                {overdueDays} {overdueDays === 1 ? 'day' : 'days'} overdue
              </Badge>
            )}
          </div>

          <Section title="Customer">
            <p className="text-base font-medium text-fg">{b.customer.name}</p>
            <div className="flex flex-col gap-1 text-sm">
              {b.customer.phone && (
                <a href={`tel:${b.customer.phone.replace(/\s/g, '')}`} className={cn('inline-flex min-h-target items-center gap-2 self-start rounded-sm text-fg underline underline-offset-4', focusRing)}>
                  <Phone className="size-4" aria-hidden="true" />
                  Call {b.customer.phone}
                </a>
              )}
              {b.customer.email && <span className="text-fg-secondary">{b.customer.email}</span>}
            </div>
          </Section>

          <Section title="Items">
            <ul className="flex flex-col divide-y divide-line text-sm">
              {b.lines.map((l, i) => (
                <li key={i} className="flex flex-col gap-0.5 py-2">
                  <span className="flex items-baseline justify-between gap-4">
                    <span className="font-medium text-fg">
                      {l.name}
                      {l.qty > 1 && <span className="text-fg-secondary"> × {l.qty}</span>}
                    </span>
                    <StoreMoney amount={l.unitPrice * l.qty} className="text-fg" />
                  </span>
                  <span className="text-fg-secondary">
                    <DateRange start={l.startDate} end={l.endDate} />
                  </span>
                  <span className="text-xs text-fg-subtle">
                    Blocked until {day(l.blockedUntil)} ({l.bufferDays}-day cleaning buffer)
                    {l.returnedAt && ' · returned'}
                  </span>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Money">
            <Facts
              rows={[
                ['Rental total', <StoreMoney key="t" amount={b.rentalTotal} />],
                ['Deposit due', <StoreMoney key="d" amount={b.depositDue} />],
                ['Deposit held', <StoreMoney key="h" amount={b.depositHeld} />],
                [
                  'Balance due',
                  b.balanceDue > 0 ? (
                    <span key="b" className="inline-flex items-center gap-1.5">
                      <Badge tone="warning" size="sm" icon={<AlertTriangle />}>
                        Unpaid
                      </Badge>
                      <StoreMoney amount={b.balanceDue} />
                    </span>
                  ) : (
                    <StoreMoney key="b" amount={0} />
                  ),
                  true,
                ],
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
