'use client';

import { useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import Link from 'next/link';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { DayPicker } from '@/components/ui/DayPicker';
import { FormField } from '@/components/ui/FormField';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/Skeleton';
import { Switch } from '@/components/ui/Switch';
import { Textarea } from '@/components/ui/Textarea';
import { useToast } from '@/components/ui/Toast';
import { useIdempotencyKey } from '@/hooks/useIdempotencyKey';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { OFFLINE_REASON } from '@/lib/booking-actions';
import { addDays, diffDays, type IsoDay } from '@/lib/day';
import { api, errorMessage, isApiError } from '@/services';
import { MethodField, StoreMoneyField } from './fields';
import type { FlowDialogProps } from './PickupDialog';
import { afterBookingChange, bookingDates, useConflictReload } from './shared';
import { receiptToast } from '@/components/print/Receipts';
import { usePaths } from '@/components/shells/paths';

/** BOOKING_CONFLICT details from POST /api/bookings/[id]/extend (E2). */
interface ExtendConflict {
  latestEnd: IsoDay;
  currentEnd: IsoDay;
  lines: {
    lineIndex: number;
    productName: string;
    reason?: string;
    conflicts: { bookingId?: string; bookingNumber?: string; customerName?: string; startDate?: IsoDay; blockedFrom: IsoDay; blockedUntil: IsoDay | null; endDate?: IsoDay }[];
  }[];
}

const QUICK = [1, 2, 3, 7];

/**
 * P-10 extend (T3): pick a later return day; a dry run prices it (OQ-19) or explains the
 * conflict with the next booking and offers the latest end that still fits (E2). Nobody can
 * override a conflict (CLAUDE.md).
 */
export function ExtendDialog({ data, settings, today, onClose }: FlowDialogProps) {
  const b = data.booking;
  const { money, day } = useStore();
  const online = useOnline();
  const { toast } = useToast();
  const key = useIdempotencyKey();
  const { end: currentEnd } = bookingDates(b);
  const first = addDays(currentEnd, 1);
  const [newEnd, setNewEnd] = useState<IsoDay>(first > today ? first : addDays(today, 1));
  const [collectNow, setCollectNow] = useState(false);
  const [pay, setPay] = useState<{ amount: number | null; method: string }>({ amount: null, method: settings.paymentMethods[0] ?? '' });
  const [note, setNote] = useState('');
  /* The latest end a conflict revealed: days after it can't be reached (E2). */
  const [maxEnd, setMaxEnd] = useState<IsoDay | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reportConflict = useConflictReload();

  const quote = useQuery(`extend-quote:${b.id}:${newEnd}`, () => api.bookings.extend(b.id, { dryRun: true, newEndDate: newEnd }), { revalidateOnFocus: false });
  const conflict = isApiError(quote.error, 'BOOKING_CONFLICT') ? (quote.error.details as unknown as ExtendConflict) : null;
  const current = quote.data && quote.data.quote.newEndDate === newEnd ? quote.data.quote : null;
  const fee = current?.fee ?? 0;
  const payAmount = collectNow ? (pay.amount ?? fee) : 0;

  function choose(day: IsoDay) {
    key.reset();
    setError(null);
    setNewEnd(day);
  }

  async function confirm() {
    if (!current) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.bookings.extend(b.id, { newEndDate: newEnd, payments: payAmount > 0 ? [{ kind: 'extension_fee', method: pay.method, amount: payAmount }] : [], note: note.trim() || undefined }, { idempotencyKey: key.get() });
      key.reset();
      afterBookingChange(res);
      toast({ tone: 'success', title: 'Extended', description: `Now due back ${day(newEnd, { weekday: 'short', day: 'numeric', month: 'short' })}.${res.quote.fee > 0 ? ` Fee ${money(res.quote.fee)}${payAmount < res.quote.fee ? ', added to the balance' : ''}.` : ''}`, ...receiptToast(res, settings) });
      onClose();
    } catch (e) {
      if (!isApiError(e, 'NETWORK')) key.reset();
      // Someone booked the item since the quote: show the fresh conflict.
      if (isApiError(e, 'BOOKING_CONFLICT')) quote.reload();
      setError(errorMessage(e));
      reportConflict(e);
    } finally {
      setSaving(false);
    }
  }

  const extra = diffDays(currentEnd, newEnd);
  const limit = conflict?.latestEnd ?? maxEnd;
  const blocked = Boolean(conflict) || (quote.error && !conflict);

  return (
    <Modal
      open
      onOpenChange={(o) => !o && !saving && onClose()}
      dismissible={!saving}
      size="lg"
      title={`Extend · ${b.bookingNumber}`}
      description={`Due back ${day(currentEnd, { weekday: 'long', day: 'numeric', month: 'long' })}. Choose the new return day.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            leftIcon={<CalendarPlus className="size-4" />}
            loading={saving}
            loadingText="Saving…"
            onClick={() => void confirm()}
            disabled={!online || !current || Boolean(blocked) || (collectNow && payAmount > 0 && !pay.method)}
            disabledReason={!online ? OFFLINE_REASON : conflict ? 'The items aren’t free for those days.' : !current ? 'Checking availability…' : 'Choose how the fee is paid.'}
          >
            {`Extend to ${day(newEnd)}${fee > 0 ? ` · fee ${money(fee)}` : ''}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5 text-fg">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Quick choices">
          {QUICK.map((n) => {
            const d = addDays(currentEnd, n);
            return (
              <Button key={n} variant={d === newEnd ? 'dark' : 'outline'} size="sm" aria-pressed={d === newEnd} onClick={() => choose(d)} disabled={d <= today} disabledReason="That day has passed.">
                +{n} {n === 1 ? 'day' : 'days'}
              </Button>
            );
          })}
        </div>
        <DayPicker label="New return day" value={newEnd} onChange={choose} today={today} minDate={first > today ? first : addDays(today, 1)} locale={settings.locale} isDisabled={limit ? (d) => d > limit && d !== newEnd : undefined} />

        <section aria-live="polite" className="flex flex-col gap-3">
          {!current && !quote.error ? (
            <div role="status" aria-label="Checking availability" className="flex flex-col gap-2">
              <Skeleton shape="text" lines={2} />
            </div>
          ) : conflict ? (
            <ConflictExplanation
              conflict={conflict}
              requested={newEnd}
              onUseLatest={(d) => {
                setMaxEnd(d);
                choose(d);
              }}
            />
          ) : quote.error ? (
            <Alert tone="error" title="Couldn’t check the new dates" action={<Button variant="outline" size="sm" onClick={quote.reload}>Try again</Button>}>
              {errorMessage(quote.error)}
            </Alert>
          ) : current ? (
            <>
              <Alert tone="success" title={`Free until ${day(newEnd, { weekday: 'short', day: 'numeric', month: 'short' })}`}>
                {extra} more {extra === 1 ? 'day' : 'days'}. Cleaning then runs to {day(current.perLine.reduce((m, p) => (p.blockedUntil > m ? p.blockedUntil : m), current.perLine[0]?.blockedUntil ?? newEnd))}.
              </Alert>
              <dl className="flex flex-col text-sm">
                {current.perLine.map((p) => (
                  <div key={p.lineIndex} className="flex items-baseline justify-between gap-4 border-b border-line py-1.5">
                    <dt className="text-fg-secondary">{b.lines[p.lineIndex]?.name}</dt>
                    <dd className="tabular">
                      <StoreMoney amount={p.fee} />
                    </dd>
                  </div>
                ))}
                <div className="flex items-baseline justify-between gap-4 py-1.5 font-semibold">
                  <dt>Extension fee</dt>
                  <dd className="tabular">
                    <StoreMoney amount={fee} />
                  </dd>
                </div>
              </dl>
              <p className="text-sm text-fg-subtle">The daily rate the booking was made at, times the extra days. A per-rental price is spread over the days booked.</p>
              {fee > 0 && (
                <>
                  <Switch label="Collect the fee now" description="Otherwise it’s added to the balance due." checked={collectNow} onCheckedChange={setCollectNow} onText="Yes" offText="No" />
                  {collectNow && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <StoreMoneyField label="Amount" value={pay.amount ?? fee} onChange={(v) => setPay((p) => ({ ...p, amount: v }))} max={fee + b.balanceDue} />
                      <MethodField value={pay.method} onChange={(m) => setPay((p) => ({ ...p, method: m }))} methods={settings.paymentMethods} />
                    </div>
                  )}
                </>
              )}
            </>
          ) : null}
        </section>

        <FormField label="Note" hint="Optional. Saved in the booking history.">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </FormField>
        {error && (
          <Alert tone="error" title="Not extended">
            {error}
          </Alert>
        )}
      </div>
    </Modal>
  );
}

function ConflictExplanation({ conflict, requested, onUseLatest }: { conflict: ExtendConflict; requested: IsoDay; onUseLatest: (d: IsoDay) => void }) {
  const paths = usePaths();
  const { day } = useStore();
  const canExtend = conflict.latestEnd > conflict.currentEnd;
  const long = (d: IsoDay) => day(d, { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <Alert
      tone="warning"
      title={canExtend ? `Can’t extend to ${long(requested)}` : 'This booking can’t be extended'}
      action={
        canExtend ? (
          <Button variant="dark" size="sm" onClick={() => onUseLatest(conflict.latestEnd)}>
            Extend to {long(conflict.latestEnd)} instead
          </Button>
        ) : undefined
      }
    >
      <ul className="flex flex-col gap-1.5">
        {conflict.lines.map((l) => (
          <li key={l.lineIndex}>
            <span className="font-medium">{l.productName}</span>{' '}
            {l.reason
              ? 'can’t be booked right now (it’s out of service or no longer active).'
              : l.conflicts
                  .filter((c) => c.bookingId)
                  .map((c, i) => (
                    <span key={i}>
                      {i > 0 && '; '}is booked by{' '}
                      <Link href={paths.booking(c.bookingId!)} className="font-medium underline underline-offset-4">
                        {c.customerName} ({c.bookingNumber})
                      </Link>{' '}
                      from {long(c.startDate ?? c.blockedFrom)}
                    </span>
                  ))}
            .
          </li>
        ))}
      </ul>
      <p className="mt-1">
        Each return needs its cleaning days before the next booking starts.{' '}
        {canExtend ? `The latest possible return is ${long(conflict.latestEnd)}.` : 'There’s no free day after the current return day.'}
      </p>
    </Alert>
  );
}
