'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { AlertCircle, AlertTriangle, Banknote, CalendarPlus, CheckCheck, HandHelping, IdCard, PackageCheck, Pencil, Phone, Undo2, X } from 'lucide-react';
import { Breadcrumbs } from '@/components/admin/Breadcrumbs';
import { BookingDetailSkeleton } from '@/components/admin/PageSkeletons';
import { DateRange, Facts, PaymentList } from '@/components/admin/DetailParts';
import { ReceiptList } from '@/components/print/Receipts';
import { useSession } from '@/components/auth/SessionProvider';
import { PhotoStrip } from '@/components/bookings/fields';
import { CancelDialog, CompleteDialog, ExtendDialog, PaymentDialog, PickupDialog, RefundDialog, ReturnDialog } from '@/components/bookings/LazyDialogs';
import { BookingHistory } from '@/components/bookings/BookingHistory';
import { lazyComponent } from '@/components/lazy';
import { actionContext, afterBookingChange, bookingDates, bookingKey, OverdueBadge, PaymentStatus, usePosSettings } from '@/components/bookings/shared';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusPill } from '@/components/ui/StatusPill';
import { Textarea } from '@/components/ui/Textarea';
import { useToast } from '@/components/ui/Toast';
import { focusRing } from '@/components/ui/styles';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { useStoreToday } from '@/hooks/useStoreToday';
import { splitWindow } from '@/lib/availability-timeline';
import { bookingActionState, type BookingAction } from '@/lib/booking-actions';
import { CANCEL_REASON_LABEL, RETURN_CONDITION_LABEL } from '@/lib/booking-constants';
import { cn } from '@/lib/cn';
import { diffDays } from '@/lib/day';
import { api, errorMessage, isApiError, type BookingDetailResponse, type BookingLineDTO } from '@/services';
import { usePaths } from '@/components/shells/paths';

type Dialog = 'pickup' | 'return' | 'extend' | 'cancel' | 'complete' | 'payment' | 'refund';

/** The WhatsApp timeline (docs/whatsapp) loads after the booking itself, below the fold. */
const BookingMessages = lazyComponent(() => import('@/components/notifications/BookingMessages').then((m) => m.BookingMessages), () => (
  <Card padding="md" aria-hidden="true">
    <Skeleton shape="text" lines={3} />
  </Card>
));

const DIALOGS = { pickup: PickupDialog, return: ReturnDialog, extend: ExtendDialog, cancel: CancelDialog, complete: CompleteDialog, payment: PaymentDialog, refund: RefundDialog } as const;

/** The state machine's next step for each status: the one cherry button (colour-system). */
const NEXT: Partial<Record<string, { action: BookingAction & Dialog; label: string; icon: ReactNode }>> = {
  reserved: { action: 'pickup', label: 'Mark picked up', icon: <HandHelping className="size-4" /> },
  picked_up: { action: 'return', label: 'Mark returned', icon: <PackageCheck className="size-4" /> },
  returned: { action: 'complete', label: 'Mark cleaned', icon: <CheckCheck className="size-4" /> },
};

/** AD-11 detail (P-07 on the admin side, D-141): one booking and every action the state machine allows. */
export function BookingDetail({ id }: { id: string }) {
  const paths = usePaths();
  const { session } = useSession();
  const role = session?.user.role ?? 'staff';
  const online = useOnline();
  const store = useStore();
  const { day, instant } = store;
  const today = useStoreToday(store.settings?.timezone);
  const q = useQuery(bookingKey(id), () => api.bookings.get(id));
  const pos = usePosSettings();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const data = q.data && q.data.booking.id === id ? q.data : undefined;

  if (!data) {
    if (q.error && !q.pending) {
      const missing = isApiError(q.error, 'NOT_FOUND');
      return (
        <>
          <Breadcrumbs items={[{ label: 'Bookings', href: paths.bookings }, { label: missing ? 'Not found' : 'Booking' }]} />
          <EmptyState
            tone="error"
            size="comfortable"
            icon={<AlertCircle />}
            title={missing ? 'This booking doesn’t exist' : 'Couldn’t load the booking'}
            description={missing ? 'The link may be wrong, or the booking was removed.' : errorMessage(q.error)}
            action={missing ? <ButtonLink href={paths.bookings} variant="outline" size="sm">All bookings</ButtonLink> : <Button variant="outline" size="sm" onClick={q.reload}>Try again</Button>}
          />
        </>
      );
    }
    return <BookingDetailSkeleton />;
  }

  const b = data.booking;
  const ctx = today && pos.data ? actionContext(data, { role, today, online, earlyPickupDays: pos.data.rental.earlyPickupDays ?? 0 }) : null;
  const state = (a: BookingAction) => (ctx ? bookingActionState(a, ctx, (d) => day(d, { weekday: 'short', day: 'numeric', month: 'short' })) : { allowed: false, reason: 'Loading…' });
  const { end } = bookingDates(b);
  const overdue = b.status === 'picked_up' && today && end < today ? diffDays(end, today) : 0;
  const next = NEXT[b.status];
  const Open = dialog ? DIALOGS[dialog] : null;

  const action = (a: Dialog, label: string, icon: ReactNode, variant: 'primary' | 'outline' | 'dark' = 'outline') => {
    const st = state(a);
    return (
      <li key={a} className="flex flex-col gap-1">
        <Button
          variant={variant}
          size="sm"
          leftIcon={icon}
          fullWidth
          disabled={!st.allowed}
          disabledReason={st.reason}
          aria-describedby={!st.allowed ? `why-${a}` : undefined}
          onClick={() => setDialog(a)}
          onPointerEnter={() => void DIALOGS[a].preload()}
          onFocus={() => void DIALOGS[a].preload()}
        >
          {label}
        </Button>
        {!st.allowed && (
          <p id={`why-${a}`} className="text-xs text-fg-subtle">
            {st.reason}
          </p>
        )}
      </li>
    );
  };

  return (
    <>
      <Breadcrumbs items={[{ label: 'Bookings', href: paths.bookings }, { label: b.bookingNumber }]} />
      <header className="mb-6 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-display-md font-medium tabular text-fg">{b.bookingNumber}</h1>
          <StatusPill status={b.status} />
          <PaymentStatus booking={b} />
          <OverdueBadge days={overdue} />
          {b.depositHeld > 0 && (
            <Badge tone="neutral" icon={<Banknote />}>
              Deposit held <StoreMoney amount={b.depositHeld} />
            </Badge>
          )}
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-secondary">
          <Link href={paths.customer(b.customer.id)} className={cn('rounded-sm font-medium text-fg underline underline-offset-4', focusRing)}>
            {b.customer.name}
          </Link>
          {b.customer.phone && (
            <a href={`tel:${b.customer.phone.replace(/\s/g, '')}`} className={cn('inline-flex items-center gap-1 rounded-sm tabular underline-offset-4 hover:underline', focusRing)}>
              <Phone className="size-3.5" aria-hidden="true" />
              {b.customer.phone}
            </a>
          )}
          <span>
            <DateRange start={bookingDates(b).start} end={end} />
          </span>
          <span className="text-fg-subtle">Booked {instant(b.createdAt)}</span>
        </p>
      </header>

      {data.collisions.length > 0 && (
        <Alert tone="warning" title={b.status === 'picked_up' ? 'Still out, and a later booking needs it' : 'A later booking is short of these items'} className="mb-6">
          <ul className="flex flex-col gap-1">
            {data.collisions.map((c) => (
              <li key={c.booking.id}>
                {c.productName} is booked by{' '}
                <Link href={paths.booking(c.booking.id)} className="font-medium underline underline-offset-4">
                  {c.booking.customerName} ({c.booking.bookingNumber})
                </Link>{' '}
                from {day(c.booking.startDate, { weekday: 'short', day: 'numeric', month: 'short' })}. Swap the item, mark it cleaned early or move that booking.
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {b.status === 'cancelled' && b.cancellation && (
        <Alert tone="info" title="Cancelled" className="mb-6">
          {CANCEL_REASON_LABEL[b.cancellation.reason]}
          {b.cancellation.note ? `: ${b.cancellation.note}` : ''}. By {b.cancellation.by.name}, {instant(b.cancellation.at)}.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card padding="none">
            <h2 className="border-b border-line px-5 py-3 text-sm font-semibold text-fg">Items</h2>
            <ul className="divide-y divide-line">
              {b.lines.map((l, i) => (
                <ItemRow key={i} line={l} status={b.status} today={today} />
              ))}
            </ul>
          </Card>

          {(b.pickup || data.returns.length > 0) && (
            <Card padding="md" className="flex flex-col gap-4">
              <h2 className="text-sm font-semibold text-fg">Pickup and return</h2>
              {b.pickup && (
                <div className="flex flex-col gap-2 text-sm">
                  <p className="text-fg">
                    Picked up {instant(b.pickup.at)} by {b.pickup.by.name}.{' '}
                    {b.pickup.idChecked && (
                      <span className="inline-flex items-center gap-1 text-fg-secondary">
                        <IdCard className="size-4" aria-hidden="true" /> Photo ID checked{b.pickup.idNote ? ` (${b.pickup.idNote})` : ''}.
                      </span>
                    )}
                  </p>
                  {b.pickup.overrideReason && <p className="text-fg-secondary">Handed over with money due: {b.pickup.overrideReason}</p>}
                  {b.pickup.note && <p className="text-fg-secondary">{b.pickup.note}</p>}
                  <PhotoStrip urls={b.pickup.photos} label="Pickup condition photo" />
                </div>
              )}
              {data.returns.length > 0 && (
                <ul className="flex flex-col divide-y divide-line border-t border-line text-sm">
                  {data.returns.map((r) => (
                    <li key={`${r.lineIndex}-${r.returnedAt}`} className="flex flex-col gap-1.5 py-3">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-fg">{b.lines[r.lineIndex]?.name}</span>
                        <Badge tone={r.condition === 'good' ? 'success' : 'danger'} size="sm" icon={r.condition === 'good' ? <CheckCheck /> : <AlertTriangle />}>
                          {RETURN_CONDITION_LABEL[r.condition]}
                        </Badge>
                      </p>
                      <p className="text-fg-secondary">
                        Back {day(r.returnDate, { weekday: 'short', day: 'numeric', month: 'short' })}
                        {r.lateDays > 0 ? `, ${r.lateDays} ${r.lateDays === 1 ? 'day' : 'days'} late` : ', on time'} · processed by {r.processedBy.name}
                      </p>
                      <Facts
                        rows={[
                          ...(r.lateFee ? [['Late fee', <StoreMoney key="l" amount={r.lateFee} />] as [string, ReactNode]] : []),
                          ...(r.damageCharge ? [['Damage charge', <StoreMoney key="d" amount={r.damageCharge} />] as [string, ReactNode]] : []),
                          ['Deposit refunded', <StoreMoney key="r" amount={r.depositRefunded} />],
                        ]}
                      />
                      {r.damageNotes && <p className="text-fg-secondary">“{r.damageNotes}”</p>}
                      <PhotoStrip urls={r.photos} label="Return photo" />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          <BookingMessages bookingId={b.id} />

          <Card padding="md">
            <h2 className="mb-4 text-sm font-semibold text-fg">History</h2>
            <BookingHistory entries={data.audit} />
          </Card>
        </div>

        <aside className="flex flex-col gap-6" aria-label="Actions and payments">
          <Card padding="md" className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-fg">Actions</h2>
            <ul className="flex flex-col gap-3">
              {next && action(next.action, next.label, next.icon, 'primary')}
              {b.status !== 'returned' && b.status !== 'completed' && b.status !== 'cancelled' && action('extend', 'Extend rental', <CalendarPlus className="size-4" />)}
              {(b.status === 'reserved' || b.status === 'picked_up') && action('cancel', 'Cancel booking', <X className="size-4" />)}
              {!next && <li className="text-sm text-fg-secondary">{b.status === 'completed' ? 'This booking is completed. Nothing else to do.' : 'This booking is cancelled. Re-renting means a new booking.'}</li>}
            </ul>
            {Boolean(pos.error) && !pos.data && <p className="text-sm text-danger-text">Couldn’t load the store’s payment settings. {errorMessage(pos.error)}</p>}
          </Card>

          <Card padding="md" className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-fg">Payments</h2>
            <Facts
              rows={[
                ['Rental', <StoreMoney key="r" amount={b.rentalTotal} />],
                ...(b.extensionFees ? [['Extension fees', <StoreMoney key="e" amount={b.extensionFees} />] as [string, ReactNode]] : []),
                ...(b.lateFees ? [['Late fees', <StoreMoney key="l" amount={b.lateFees} />] as [string, ReactNode]] : []),
                ...(b.damageCharges ? [['Damage charges', <StoreMoney key="d" amount={b.damageCharges} />] as [string, ReactNode]] : []),
                ['Paid', <StoreMoney key="p" amount={b.paid} />],
                ['Balance due', <StoreMoney key="b" amount={b.balanceDue} />, true],
              ]}
            />
            <div className="border-t border-line pt-2">
              <Facts
                rows={[
                  ['Deposit due', <StoreMoney key="dd" amount={b.depositDue} />],
                  ['Deposit held', <StoreMoney key="dh" amount={b.depositHeld} />, true],
                  ['Deposit refunded', <StoreMoney key="dr" amount={b.depositRefunded} />],
                ]}
              />
            </div>
            <ul className="flex flex-col gap-3">
              {action('payment', 'Add payment', <Banknote className="size-4" />)}
              {action('refund', 'Refund', <Undo2 className="size-4" />)}
            </ul>
            <div className="border-t border-line pt-3">
              <PaymentList payments={data.payments} />
            </div>
            {pos.data && (
              <div className="flex flex-col gap-2 border-t border-line pt-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-secondary">Receipts</h3>
                <ReceiptList data={data} settings={pos.data} />
              </div>
            )}
          </Card>

          <NotesCard data={data} online={online} />
        </aside>
      </div>

      {Open && pos.data && today && <Open data={data} settings={pos.data} today={today} onClose={() => setDialog(null)} />}
    </>
  );
}

function ItemRow({ line: l, status, today }: { line: BookingLineDTO; status: string; today: string | null }) {
  const { day } = useStore();
  const { cleaning } = splitWindow(l);
  const out = status === 'picked_up' && !l.returnedAt;
  const late = out && today && l.endDate < today;
  return (
    <li className="grid grid-cols-1 gap-x-6 gap-y-1 px-5 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium text-fg">
          {l.name}
          {l.qty > 1 && <span className="text-fg-secondary"> × {l.qty}</span>}
        </span>
        <span className="text-fg-secondary">
          <DateRange start={l.startDate} end={l.endDate} />
        </span>
        <span className="text-xs text-fg-subtle">
          {status === 'completed'
            ? 'Cleaned and back in stock'
            : status === 'cancelled'
              ? 'Released: no days blocked'
              : late
            ? `Still out. Cleaning (${l.bufferDays} ${l.bufferDays === 1 ? 'day' : 'days'}) starts once it’s back.`
            : cleaning
              ? `Cleaning ${day(cleaning.from)} – ${day(cleaning.until)} · blocked until ${day(l.blockedUntil)}`
              : 'No cleaning days'}
        </span>
      </div>
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <StoreMoney amount={l.lineTotal} className="text-fg" />
        <span className="text-xs text-fg-subtle">
          Deposit <StoreMoney amount={l.depositAmount} />
        </span>
        {l.returnedAt ? (
          <Badge tone={l.condition && l.condition !== 'good' ? 'danger' : 'success'} size="sm" icon={l.condition && l.condition !== 'good' ? <AlertTriangle /> : <CheckCheck />}>
            Back{l.condition ? ` · ${RETURN_CONDITION_LABEL[l.condition]}` : ''}
          </Badge>
        ) : out ? (
          <Badge tone={late ? 'danger' : 'info'} size="sm" icon={<HandHelping />}>
            {late ? 'Overdue' : 'Out'}
          </Badge>
        ) : null}
      </div>
    </li>
  );
}

function NotesCard({ data, online }: { data: BookingDetailResponse; online: boolean }) {
  const b = data.booking;
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(b.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await api.bookings.update(b.id, { notes: text.trim() });
      afterBookingChange(res);
      setEditing(false);
      toast({ tone: 'success', title: 'Notes saved' });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card padding="md" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-fg">Notes</h2>
        {!editing && (
          <Button variant="ghost" size="sm" leftIcon={<Pencil className="size-4" />} onClick={() => { setText(b.notes ?? ''); setEditing(true); }} disabled={!online} disabledReason="You’re offline. This needs a connection.">
            Edit notes
          </Button>
        )}
      </div>
      {editing ? (
        <>
          <FormField label="Notes for the team" hideLabel hint="Seen by staff only. Saved in the history.">
            <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} autoFocus />
          </FormField>
          {error && <p className="text-sm font-medium text-danger-text">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="dark" size="sm" loading={saving} onClick={() => void save()}>
              Save notes
            </Button>
          </div>
        </>
      ) : (
        <p className={cn('whitespace-pre-line text-sm', b.notes ? 'text-fg' : 'text-fg-subtle')}>{b.notes || 'No notes yet.'}</p>
      )}
    </Card>
  );
}
