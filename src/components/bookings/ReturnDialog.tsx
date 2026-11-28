'use client';

import { useState, type ReactNode } from 'react';
import { PackageCheck } from 'lucide-react';
import Link from 'next/link';
import { useSession } from '@/components/auth/SessionProvider';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { DayPicker } from '@/components/ui/DayPicker';
import { FormField } from '@/components/ui/FormField';
import { Modal } from '@/components/ui/Modal';
import { RadioGroup } from '@/components/ui/RadioGroup';
import { Textarea } from '@/components/ui/Textarea';
import { useToast } from '@/components/ui/Toast';
import { useIdempotencyKey } from '@/hooks/useIdempotencyKey';
import { useOnline } from '@/hooks/useOnline';
import { OFFLINE_REASON } from '@/lib/booking-actions';
import { RETURN_CONDITION_LABEL, RETURN_CONDITIONS, type ReturnCondition } from '@/lib/booking-constants';
import { cn } from '@/lib/cn';
import { diffDays, toStoreDay } from '@/lib/day';
import { allocate } from '@/lib/pricing';
import { lateFeeFor, suggestDepositRefund } from '@/lib/rental-fees';
import { api, errorMessage, isApiError, type BookingCollision } from '@/services';
import { MethodField, PhotoPicker, StoreMoneyField } from './fields';
import type { FlowDialogProps } from './PickupDialog';
import { afterBookingChange, useConflictReload } from './shared';
import { receiptToast } from '@/components/print/Receipts';
import { usePaths } from '@/components/shells/paths';

interface LineState {
  returning: boolean;
  condition: ReturnCondition;
  notes: string;
  charge: number | null;
  photos: string[];
}

/**
 * P-09 return (T6, T6a): condition per item, late days and fee from settings, damage charges,
 * and the deposit refund calculator (held − fees − charges, OQ-21) that staff can adjust with
 * a reason. A late return that collides with the next booking is saved anyway (E3) and the
 * collision is shown at the end.
 */
export function ReturnDialog({ data, settings, today, onClose }: FlowDialogProps) {
  const paths = usePaths();
  const b = data.booking;
  const { session } = useSession();
  const isAdmin = session?.user.role === 'admin';
  const { money, day } = useStore();
  const online = useOnline();
  const { toast } = useToast();
  const key = useIdempotencyKey();
  const methods = settings.paymentMethods;
  const rule = settings.rental.lateFee;
  const open = b.lines.map((line, index) => ({ line, index })).filter(({ line }) => !line.returnedAt);
  const pickedOn = b.pickedUpAt ? toStoreDay(new Date(b.pickedUpAt), settings.timezone) : open[0]?.line.startDate ?? today;

  const [returnDate, setReturnDate] = useState(today);
  const [backdateReason, setBackdateReason] = useState('');
  const [lines, setLines] = useState<Record<number, LineState>>(() => Object.fromEntries(open.map(({ index }) => [index, { returning: true, condition: 'good', notes: '', charge: 0, photos: [] }])));
  const [lateOverride, setLateOverride] = useState<{ on: boolean; amount: number | null; reason: string }>({ on: false, amount: null, reason: '' });
  const [refund, setRefund] = useState<{ amount: number | null; method: string; touched: boolean }>({ amount: null, method: methods[0] ?? '', touched: false });
  const [adjustReason, setAdjustReason] = useState('');
  const [collect, setCollect] = useState<{ amount: number | null; method: string }>({ amount: null, method: methods[0] ?? '' });
  const [uploading, setUploading] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const conflict = useConflictReload();
  const [done, setDone] = useState<BookingCollision[] | null>(null);

  const setLine = (index: number, patch: Partial<LineState>) => {
    key.reset();
    setLines((all) => ({ ...all, [index]: { ...all[index]!, ...patch } }));
  };

  /* ---------- the quote, live (the handler re-computes it, D-122 pattern) ---------- */
  const back = open.filter(({ index }) => lines[index]!.returning);
  const computed = back.map(({ line, index }) => ({ index, line, ...lateFeeFor(line, returnDate, rule) }));
  const computedLate = computed.reduce((n, c) => n + c.fee, 0);
  const lateFees = lateOverride.on ? (lateOverride.amount ?? 0) : computedLate;
  const lateShares = lateOverride.on ? allocate(lateFees, computed.map((c) => c.fee || (computedLate === 0 ? 1 : 0))) : computed.map((c) => c.fee);
  const damageCharges = back.reduce((n, { index }) => n + (lines[index]!.condition === 'good' ? 0 : (lines[index]!.charge ?? 0)), 0);
  const finalReturn = back.length === open.length;
  /* D-196: what's still unpaid on the booking (rent, extensions) is settled with this return's fees. */
  const rentDue = b.balanceDue;
  const charges = rentDue + lateFees + damageCharges;
  const sugg = suggestDepositRefund({ held: b.depositHeld, returnedDeposit: back.reduce((n, { line }) => n + line.depositAmount, 0), finalReturn, charges });
  const refundAmount = refund.touched ? (refund.amount ?? 0) : sugg.suggested;
  const adjusted = refundAmount !== sugg.suggested;
  const kept = Math.min(Math.max(0, sugg.refundable - refundAmount), charges);
  const owed = charges - kept;
  const collecting = collect.amount ?? 0;
  /* The deposit kept, then what's collected, pay unpaid rent first, then late fees, then damage (as the handler does). */
  const owedPayments = () => {
    const keptRent = Math.min(kept, rentDue);
    const keptLate = Math.min(kept - keptRent, lateFees);
    const rent = Math.min(collecting, rentDue - keptRent);
    const late = Math.min(collecting - rent, lateFees - keptLate);
    const damage = collecting - rent - late;
    return [
      ...(rent > 0 ? [{ kind: 'rental' as const, method: collect.method, amount: rent }] : []),
      ...(late > 0 ? [{ kind: 'late_fee' as const, method: collect.method, amount: late }] : []),
      ...(damage > 0 ? [{ kind: 'damage_charge' as const, method: collect.method, amount: damage }] : []),
    ];
  };

  const problems = [
    back.length === 0 && 'Tick at least one item that came back.',
    back.some(({ index }) => lines[index]!.condition !== 'good' && lines[index]!.notes.trim().length < 3) && 'Describe what’s wrong with each item that isn’t in good condition.',
    returnDate < today && backdateReason.trim().length < 3 && 'Say why the return is recorded on an earlier day.',
    lateOverride.on && lateOverride.reason.trim().length < 3 && 'Say why the late fee changed.',
    adjusted && adjustReason.trim().length < 3 && 'Say why the refund differs from the suggestion.',
    refundAmount > 0 && !refund.method && 'Choose how the deposit goes back.',
    collecting > 0 && !collect.method && 'Choose how the customer pays.',
    collecting > owed && `That’s more than the ${money(owed)} owed.`,
    uploading > 0 && 'Wait for the photos to finish uploading.',
  ].filter(Boolean) as string[];

  async function confirm() {
    setSubmitted(true);
    if (problems.length) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.bookings.return(
        b.id,
        {
          returnDate,
          backdateReason: returnDate < today ? backdateReason.trim() : undefined,
          lines: back.map(({ index }) => {
            const l = lines[index]!;
            return { lineIndex: index, condition: l.condition, damageNotes: l.condition === 'good' ? undefined : l.notes.trim(), damageCharge: l.condition === 'good' ? 0 : (l.charge ?? 0), photos: l.photos };
          }),
          lateFeeOverride: lateOverride.on ? { amount: lateFees, reason: lateOverride.reason.trim() } : undefined,
          depositRefund: refundAmount > 0 ? { amount: refundAmount, method: refund.method } : undefined,
          adjustReason: adjusted ? adjustReason.trim() : undefined,
          payments: owedPayments(),
        },
        { idempotencyKey: key.get() }
      );
      key.reset();
      afterBookingChange(res);
      if (res.nextBookingConflicts.length) setDone(res.nextBookingConflicts);
      else {
        toast({ tone: 'success', title: finalReturn ? 'Returned' : 'Partly returned', description: finalReturn ? 'Everything is back and in cleaning.' : `${back.length} of ${open.length} items are back. The rest are still out.`, ...receiptToast(res, settings) });
        onClose();
      }
    } catch (e) {
      if (!isApiError(e, 'NETWORK')) key.reset();
      setError(errorMessage(e));
      conflict(e);
    } finally {
      setSaving(false);
    }
  }

  if (done) {
    return (
      <Modal open onOpenChange={(o) => !o && onClose()} title="Return saved" description="The return is recorded. One thing needs attention." footer={<Button variant="dark" onClick={onClose}>Done</Button>}>
        <Alert tone="warning" title="This return collides with a later booking">
          <ul className="flex flex-col gap-1">
            {done.map((c) => (
              <li key={c.booking.id}>
                {c.productName} is needed by{' '}
                <Link href={paths.booking(c.booking.id)} className="font-medium underline underline-offset-4">
                  {c.booking.customerName} ({c.booking.bookingNumber})
                </Link>{' '}
                from {day(c.booking.startDate)}, before it’s cleaned. Swap the item, mark it cleaned early or move that booking’s dates.
              </li>
            ))}
          </ul>
        </Alert>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && !saving && onClose()}
      dismissible={!saving}
      size="lg"
      title={`Return · ${b.bookingNumber}`}
      description={`${b.customer.name} is bringing back ${open.length === 1 ? '1 item' : `up to ${open.length} items`}.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" leftIcon={<PackageCheck className="size-4" />} loading={saving} loadingText="Saving…" onClick={() => void confirm()} disabled={!online} disabledReason={OFFLINE_REASON}>
            {refundAmount > 0 ? `Confirm return · refund ${money(refundAmount)}` : collecting > 0 ? `Confirm return · collect ${money(collecting)}` : 'Confirm return'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6 text-fg">
        <section className="flex flex-col gap-2" aria-label="Return day">
          <p className="text-sm">
            Returned on <span className="font-semibold">{day(returnDate, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
            {returnDate === today && <span className="text-fg-subtle"> (today)</span>}
          </p>
          {isAdmin && pickedOn < today && (
            <details className="text-sm">
              <summary className="cursor-pointer text-fg-secondary underline underline-offset-4">It came back on an earlier day</summary>
              <div className="mt-3 flex flex-col gap-3">
                <DayPicker label="Return day" value={returnDate} onChange={(d) => { key.reset(); setReturnDate(d); }} today={today} minDate={pickedOn} maxDate={today} locale={settings.locale} />
                {returnDate < today && (
                  <FormField label="Why is it recorded late?" required error={submitted && backdateReason.trim().length < 3 ? 'Say why.' : undefined}>
                    <Textarea rows={2} value={backdateReason} onChange={(e) => setBackdateReason(e.target.value)} maxLength={300} />
                  </FormField>
                )}
              </div>
            </details>
          )}
        </section>

        <section className="flex flex-col gap-3" aria-label="Items">
          {open.map(({ line, index }) => {
            const st = lines[index]!;
            const late = lateFeeFor(line, returnDate, rule);
            return (
              <div key={index} className={cn('flex flex-col gap-3 rounded-md border p-3', st.returning ? 'border-line-strong' : 'border-line bg-surface-muted')}>
                <Checkbox
                  label={
                    <span className="font-medium">
                      {line.name}
                      {line.qty > 1 && <span className="text-fg-secondary"> × {line.qty}</span>}
                    </span>
                  }
                  description={
                    <>
                      Due back {day(line.endDate, { weekday: 'short', day: 'numeric', month: 'short' })}
                      {late.lateDays > 0
                        ? ` · ${late.lateDays} ${late.lateDays === 1 ? 'day' : 'days'} late`
                        : returnDate < line.endDate
                          ? ` · ${diffDays(returnDate, line.endDate)} ${diffDays(returnDate, line.endDate) === 1 ? 'day' : 'days'} early (unused days aren’t refunded)`
                          : ' · on time'}
                    </>
                  }
                  checked={st.returning}
                  onChange={(e) => setLine(index, { returning: e.target.checked })}
                />
                {st.returning && (
                  <>
                    <RadioGroup
                      legend="Condition"
                      orientation="horizontal"
                      options={RETURN_CONDITIONS.map((c) => ({ value: c, label: RETURN_CONDITION_LABEL[c] }))}
                      value={st.condition}
                      onValueChange={(c) => setLine(index, { condition: c, charge: c === 'lost' ? line.depositAmount : c === 'good' ? 0 : st.charge })}
                    />
                    {st.condition !== 'good' && (
                      <div className="flex flex-col gap-3 border-l-2 border-line-strong pl-3">
                        <FormField label="What’s wrong" required error={submitted && st.notes.trim().length < 3 ? 'Describe what’s wrong.' : undefined}>
                          <Textarea rows={2} value={st.notes} onChange={(e) => setLine(index, { notes: e.target.value })} maxLength={500} />
                        </FormField>
                        <StoreMoneyField
                          label={st.condition === 'lost' ? 'Charge for the lost item' : 'Damage charge'}
                          value={st.charge}
                          onChange={(v) => setLine(index, { charge: v })}
                          hint={st.condition === 'lost' ? `Starts at this item’s deposit (${money(line.depositAmount)}), which is kept. Add a replacement cost if needed.` : 'Repair or cleaning cost, if the customer pays for it. Leave 0 if not.'}
                          className="max-w-xs"
                        />
                        <PhotoPicker label="Damage photos" value={st.photos} onChange={(next) => setLines((all) => ({ ...all, [index]: { ...all[index]!, photos: typeof next === 'function' ? next(all[index]!.photos) : next } }))} onBusy={(busy) => setUploading((n) => Math.max(0, n + (busy ? 1 : -1)))} />
                        <p className="text-sm text-fg-subtle">
                          {st.condition === 'lost' ? 'The unit is taken out of stock.' : 'The unit is taken out of service until someone puts it back.'} Later bookings for it are flagged.
                        </p>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </section>

        <section className="flex flex-col gap-3" aria-labelledby="return-money">
          <h3 id="return-money" className="text-sm font-semibold">
            Fees and deposit
          </h3>
          <dl className="flex flex-col text-sm" aria-live="polite">
            {computed.map((c, i) => (
              <Row
                key={c.index}
                label={
                  <>
                    Late fee · {c.line.name}
                    <span className="block text-xs text-fg-subtle">
                      {c.lateDays === 0
                        ? 'On time'
                        : c.billableDays === 0
                          ? `${c.lateDays} late, within ${rule.graceDays} grace ${rule.graceDays === 1 ? 'day' : 'days'}`
                          : `${c.billableDays} ${c.billableDays === 1 ? 'day' : 'days'} × ${money(c.perDay)}${rule.graceDays ? ` (after ${rule.graceDays} grace)` : ''}`}
                    </span>
                  </>
                }
                value={<StoreMoney amount={lateShares[i] ?? 0} />}
              />
            ))}
            {damageCharges > 0 && <Row label="Damage and loss charges" value={<StoreMoney amount={damageCharges} />} />}
            {rentDue > 0 && <Row label={<>Rent still unpaid<span className="block text-xs text-fg-subtle">Taken from the deposit first, or collected below</span></>} value={<StoreMoney amount={rentDue} />} />}
            <Row label={finalReturn ? 'Deposit held' : 'Deposit for the items coming back'} value={<StoreMoney amount={sugg.refundable} />} />
            <Row label={rentDue > 0 ? 'Suggested refund (deposit − unpaid rent − fees − charges)' : 'Suggested refund (deposit − fees − charges)'} value={<StoreMoney amount={sugg.suggested} />} emphasis />
            {owed > 0 && <Row label="Customer still owes" value={<StoreMoney amount={owed} />} emphasis />}
          </dl>

          {isAdmin && computed.length > 0 && (
            <div className="flex flex-col gap-2">
              <Checkbox label="Change or waive the late fee" description="Admin only. Recorded with the reason." checked={lateOverride.on} onChange={(e) => { key.reset(); setLateOverride((o) => ({ ...o, on: e.target.checked, amount: o.amount ?? computedLate })); }} />
              {lateOverride.on && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <StoreMoneyField label="Late fee for this return" value={lateOverride.amount} onChange={(v) => setLateOverride((o) => ({ ...o, amount: v }))} hint={`Worked out: ${money(computedLate)}. 0 waives it.`} />
                  <FormField label="Reason" required error={submitted && lateOverride.reason.trim().length < 3 ? 'Say why.' : undefined}>
                    <Textarea rows={2} value={lateOverride.reason} onChange={(e) => setLateOverride((o) => ({ ...o, reason: e.target.value }))} maxLength={300} />
                  </FormField>
                </div>
              )}
            </div>
          )}

          {sugg.refundable > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              <StoreMoneyField
                label="Deposit refunded now"
                value={refundAmount}
                onChange={(v) => { key.reset(); setRefund((r) => ({ ...r, amount: v, touched: true })); }}
                max={sugg.refundable}
                hint={`Up to ${money(sugg.refundable)}.${kept > 0 ? ` ${money(kept)} is kept for the fees.` : ''}`}
              />
              <MethodField label="Refund method" value={refund.method} onChange={(m) => setRefund((r) => ({ ...r, method: m }))} methods={methods} />
              {adjusted && (
                <FormField label="Why is the refund different?" required className="sm:col-span-2" error={submitted && adjustReason.trim().length < 3 ? 'Say why the refund differs from the suggestion.' : undefined}>
                  <Textarea rows={2} value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} maxLength={300} />
                </FormField>
              )}
            </div>
          )}

          {owed > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              <StoreMoneyField label="Collected now" value={collect.amount} onChange={(v) => setCollect((c) => ({ ...c, amount: v }))} max={owed} hint={`Up to ${money(owed)}. A receipt is printed for it. Leave empty to keep it on the balance due.`} />
              <MethodField value={collect.method} onChange={(m) => setCollect((c) => ({ ...c, method: m }))} methods={methods} />
            </div>
          )}

          {!finalReturn && back.length > 0 && <Alert tone="info">Partial return: the items left unticked stay out, and their deposit stays held.</Alert>}
        </section>

        {submitted && problems.length > 0 && (
          <Alert tone="error" title="Before confirming">
            <ul className="list-disc pl-5">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Alert>
        )}
        {error && (
          <Alert tone="error" title="The return wasn’t saved">
            {error}
          </Alert>
        )}
        {data.collisions.length > 0 && (
          <Alert tone="warning" title="A later booking is waiting for these items">
            {data.collisions.map((c) => `${c.productName}: ${c.booking.customerName} from ${day(c.booking.startDate)}`).join(' · ')}
          </Alert>
        )}
      </div>
    </Modal>
  );
}

function Row({ label, value, emphasis }: { label: ReactNode; value: ReactNode; emphasis?: boolean }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4 border-b border-line py-1.5 last:border-b-0', emphasis && 'font-semibold')}>
      <dt className={emphasis ? 'text-fg' : 'text-fg-secondary'}>{label}</dt>
      <dd className="text-right tabular text-fg">{value}</dd>
    </div>
  );
}
