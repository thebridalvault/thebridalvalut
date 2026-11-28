'use client';

import { useState } from 'react';
import { Banknote, CheckCheck, Undo2 } from 'lucide-react';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { RadioGroup } from '@/components/ui/RadioGroup';
import { Textarea } from '@/components/ui/Textarea';
import { useToast } from '@/components/ui/Toast';
import { useIdempotencyKey } from '@/hooks/useIdempotencyKey';
import { useOnline } from '@/hooks/useOnline';
import { OFFLINE_REASON } from '@/lib/booking-actions';
import { CANCEL_REASON_LABEL, CANCEL_REASONS, DEPOSIT_OFFSET_METHOD, type CancelReason } from '@/lib/booking-constants';
import { diffDays } from '@/lib/day';
import type { OrderPaymentInput } from '@/validators/booking';
import { api, errorMessage, isApiError, type PaymentKind } from '@/services';
import { MethodField, StoreMoneyField } from './fields';
import type { FlowDialogProps } from './PickupDialog';
import { afterBookingChange, bookingDates, bookingKey, useConflictReload } from './shared';
import { receiptToast } from '@/components/print/Receipts';
import { invalidate } from '@/hooks/useQuery';

/* ---------- cancel (T5) ---------- */

/** P-11: reason required; refunds are the staff's choice, capped at what was paid (OQ-17). */
export function CancelDialog({ data, settings, onClose }: FlowDialogProps) {
  const online = useOnline();
  const b = data.booking;
  const { money } = useStore();
  const { toast } = useToast();
  const key = useIdempotencyKey();
  const methods = settings.paymentMethods;
  const [reason, setReason] = useState<CancelReason | undefined>(undefined);
  const [note, setNote] = useState('');
  const [refund, setRefund] = useState<{ amount: number | null; method: string }>({ amount: 0, method: methods[0] ?? '' });
  const [deposit, setDeposit] = useState<{ amount: number | null; method: string }>({ amount: b.depositHeld, method: methods[0] ?? '' });
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const conflict = useConflictReload();

  const problems = [!reason && 'Choose a reason.', reason === 'other' && note.trim().length < 3 && 'Say why the booking is cancelled.'].filter(Boolean) as string[];
  const refundAmount = refund.amount ?? 0;
  const depositAmount = deposit.amount ?? 0;

  async function confirm() {
    setSubmitted(true);
    if (problems.length) throw new Error('invalid');
    setError(null);
    try {
      const res = await api.bookings.cancel(
        b.id,
        {
          reason: reason!,
          note: note.trim() || undefined,
          refunds: [
            ...(refundAmount > 0 ? [{ kind: 'refund' as const, amount: refundAmount, method: refund.method }] : []),
            ...(depositAmount > 0 ? [{ kind: 'deposit_refund' as const, amount: depositAmount, method: deposit.method }] : []),
          ],
        },
        { idempotencyKey: key.get() }
      );
      key.reset();
      afterBookingChange(res);
      toast({ tone: 'success', title: 'Booking cancelled', description: `The items are free again.${refundAmount + depositAmount > 0 ? ` ${money(refundAmount + depositAmount)} refunded.` : ''}` });
    } catch (e) {
      if (!isApiError(e, 'NETWORK')) key.reset();
      setError(errorMessage(e));
      conflict(e);
      throw e;
    }
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      destructive
      title={`Cancel booking ${b.bookingNumber}?`}
      description={`The items are released at once for other bookings. This can’t be undone: re-renting means a new booking.`}
      confirmLabel={refundAmount + depositAmount > 0 ? `Cancel and refund ${money(refundAmount + depositAmount)}` : 'Cancel booking'}
      confirmDisabledReason={online ? undefined : OFFLINE_REASON}
      cancelLabel="Keep booking"
      onConfirm={confirm}
    >
      <div className="flex flex-col gap-4 text-fg">
        <RadioGroup legend="Reason" options={CANCEL_REASONS.map((r) => ({ value: r, label: CANCEL_REASON_LABEL[r] }))} value={reason} onValueChange={setReason} error={submitted && !reason ? 'Choose a reason.' : undefined} />
        <FormField label="Details" required={reason === 'other'} hint={reason === 'other' ? undefined : 'Optional. Saved in the booking history.'} error={submitted && reason === 'other' && note.trim().length < 3 ? 'Say why the booking is cancelled.' : undefined}>
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </FormField>
        {b.paid > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <StoreMoneyField label="Refund of rental paid" value={refund.amount} onChange={(v) => setRefund((r) => ({ ...r, amount: v }))} max={b.paid} hint={`Paid so far: ${money(b.paid)}. The store decides how much goes back.`} />
            <MethodField value={refund.method} onChange={(m) => setRefund((r) => ({ ...r, method: m }))} methods={methods} />
          </div>
        )}
        {b.depositHeld > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <StoreMoneyField label="Deposit refunded" value={deposit.amount} onChange={(v) => setDeposit((d) => ({ ...d, amount: v }))} max={b.depositHeld} hint={`Held: ${money(b.depositHeld)}.`} />
            <MethodField value={deposit.method} onChange={(m) => setDeposit((d) => ({ ...d, method: m }))} methods={methods} />
          </div>
        )}
        {b.paid === 0 && b.depositHeld === 0 && <p className="text-sm text-fg-secondary">Nothing was paid, so there’s nothing to refund.</p>}
        {error && !problems.length && <Alert tone="error" title="Not cancelled">{error}</Alert>}
      </div>
    </ConfirmDialog>
  );
}

/* ---------- mark cleaned (T7) ---------- */

/** Ends the cleaning. Early (before the last cleaning day) frees the item sooner, so a reason is required (D-149). */
export function CompleteDialog({ data, today, onClose }: FlowDialogProps) {
  const online = useOnline();
  const b = data.booking;
  const { day } = useStore();
  const { toast } = useToast();
  const { blockedUntil } = bookingDates(b);
  const early = blockedUntil > today;
  const daysEarly = early ? diffDays(today, blockedUntil) : 0;
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const conflict = useConflictReload();

  async function confirm() {
    setSubmitted(true);
    if (early && note.trim().length < 3) throw new Error('invalid');
    setError(null);
    try {
      const res = await api.bookings.complete(b.id, { note: note.trim() || undefined });
      afterBookingChange(res);
      toast({ tone: 'success', title: 'Marked cleaned', description: 'The booking is completed and the items can be booked again.' });
    } catch (e) {
      setError(errorMessage(e));
      conflict(e);
      throw e;
    }
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Mark as cleaned and ready?"
      description={early ? `Cleaning was booked until ${day(blockedUntil, { weekday: 'short', day: 'numeric', month: 'short' })}. Marking it ready now frees ${daysEarly === 1 ? '1 cleaning day' : `${daysEarly} cleaning days`} early, and it’s recorded in the history.` : 'This completes the booking. The items stop blocking the calendar.'}
      confirmLabel="Mark cleaned"
      confirmDisabledReason={online ? undefined : OFFLINE_REASON}
      confirmVariant="dark"
      confirmIcon={<CheckCheck className="size-4" />}
      onConfirm={confirm}
    >
      <div className="flex flex-col gap-3">
        <FormField label={early ? 'Why is it ready early?' : 'Note'} required={early} hint={early ? undefined : 'Optional.'} error={submitted && early && note.trim().length < 3 ? 'Say why the cleaning finished early.' : undefined}>
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </FormField>
        {error && <Alert tone="error" title="Not saved">{error}</Alert>}
      </div>
    </ConfirmDialog>
  );
}

/* ---------- add a payment ---------- */

const DUE_KINDS: { kind: OrderPaymentInput['kind']; label: string }[] = [
  { kind: 'rental', label: 'Rental' },
  { kind: 'extension_fee', label: 'Extension fee' },
  { kind: 'late_fee', label: 'Late fee' },
  { kind: 'damage_charge', label: 'Damage charge' },
];

/** POST /api/orders/[id]/payments: what's still due, by kind (charges minus what came in for each). */
export function PaymentDialog({ data, settings, onClose }: FlowDialogProps) {
  const online = useOnline();
  const b = data.booking;
  const { money } = useStore();
  const { toast } = useToast();
  const key = useIdempotencyKey();
  const charged: Record<string, number> = { rental: b.rentalTotal, extension_fee: b.extensionFees, late_fee: b.lateFees, damage_charge: b.damageCharges };
  const paidFor = (kind: PaymentKind) => data.payments.filter((p) => p.kind === kind && p.direction === 'in').reduce((n, p) => n + p.amount, 0);
  const depositDue = b.status === 'reserved' || b.status === 'picked_up' ? Math.max(0, b.depositDue - b.depositHeld) : 0;
  const options = [
    ...DUE_KINDS.map((k) => ({ ...k, due: Math.min(b.balanceDue, Math.max(0, (charged[k.kind] ?? 0) - paidFor(k.kind))) })).filter((k) => k.due > 0),
    ...(depositDue > 0 ? [{ kind: 'deposit' as const, label: 'Security deposit', due: depositDue }] : []),
  ];
  const [kind, setKind] = useState<OrderPaymentInput['kind'] | undefined>(options[0]?.kind);
  const due = options.find((o) => o.kind === kind)?.due ?? 0;
  const [amount, setAmount] = useState<number | null>(options[0]?.due ?? null);
  const [method, setMethod] = useState(settings.paymentMethods[0] ?? '');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const conflict = useConflictReload();
  const value = amount ?? 0;

  async function confirm() {
    if (!kind || value <= 0 || !method) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.orders.addPayment(b.orderId, { bookingId: b.id, kind, method, amount: value, reference: reference.trim() || undefined }, { idempotencyKey: key.get() });
      key.reset();
      void invalidate(bookingKey(b.id));
      for (const prefix of ['bookings', 'dashboard', `customer:${b.customer.id}`, 'customers']) void invalidate(prefix);
      toast({ tone: 'success', title: 'Payment recorded', description: `${money(value)} by ${method}.`, ...receiptToast({ booking: b, receipt: res.receipt }, settings) });
      onClose();
    } catch (e) {
      if (!isApiError(e, 'NETWORK')) key.reset();
      setError(errorMessage(e));
      conflict(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && !saving && onClose()}
      dismissible={!saving}
      title="Add a payment"
      description={`Balance due ${money(b.balanceDue)}${depositDue > 0 ? ` · deposit due ${money(depositDue)}` : ''}.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" leftIcon={<Banknote className="size-4" />} loading={saving} loadingText="Saving…" onClick={() => void confirm()} disabled={!online || !kind || value <= 0 || !method} disabledReason={online ? "Enter an amount and a method." : OFFLINE_REASON}>
            {value > 0 && method ? `Record ${money(value)} by ${method}` : 'Record payment'}
          </Button>
        </>
      }
    >
      {options.length === 0 ? (
        <p className="text-fg-secondary">Nothing is due on this booking.</p>
      ) : (
        <div className="flex flex-col gap-4 text-fg">
          <RadioGroup
            legend="What for"
            options={options.map((o) => ({ value: o.kind, label: o.label, description: `Due ${money(o.due)}` }))}
            value={kind}
            onValueChange={(k) => {
              key.reset();
              setKind(k);
              setAmount(options.find((o) => o.kind === k)?.due ?? null);
            }}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <StoreMoneyField label="Amount" value={amount} onChange={(v) => { key.reset(); setAmount(v); }} max={due} hint={`Up to ${money(due)}.`} required />
            <MethodField value={method} onChange={setMethod} methods={settings.paymentMethods} />
          </div>
          <FormField label="Reference" hint="Optional, e.g. the UPI or card reference.">
            <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} />
          </FormField>
          {error && <Alert tone="error" title="Not recorded">{error}</Alert>}
        </div>
      )}
    </Modal>
  );
}

/* ---------- refund (Admin) ---------- */

/** POST /api/orders/[id]/refunds (Admin only): money paid or the deposit held, with a reason. */
export function RefundDialog({ data, settings, onClose }: FlowDialogProps) {
  const online = useOnline();
  const b = data.booking;
  const { money } = useStore();
  const { toast } = useToast();
  const key = useIdempotencyKey();
  const cashPaid = data.payments.filter((p) => p.direction === 'in' && p.kind !== 'deposit' && p.method !== DEPOSIT_OFFSET_METHOD).reduce((n, p) => n + p.amount, 0) - data.payments.filter((p) => p.kind === 'refund').reduce((n, p) => n + p.amount, 0);
  const options = [
    ...(cashPaid > 0 ? [{ value: 'refund' as const, label: 'Money paid', max: cashPaid }] : []),
    ...(b.depositHeld > 0 ? [{ value: 'deposit_refund' as const, label: 'Deposit held', max: b.depositHeld }] : []),
  ];
  const [kind, setKind] = useState<'refund' | 'deposit_refund' | undefined>(options[0]?.value);
  const max = options.find((o) => o.value === kind)?.max ?? 0;
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState(settings.paymentMethods[0] ?? '');
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const conflict = useConflictReload();
  const value = amount ?? 0;

  async function confirm() {
    setSubmitted(true);
    if (!kind || value <= 0 || !method || reason.trim().length < 3) throw new Error('invalid');
    setError(null);
    try {
      await api.orders.refund(b.orderId, { kind, bookingId: b.id, amount: value, method, reason: reason.trim() }, { idempotencyKey: key.get() });
      key.reset();
      void invalidate(bookingKey(b.id));
      for (const prefix of ['bookings', 'dashboard', `customer:${b.customer.id}`, 'customers']) void invalidate(prefix);
      toast({ tone: 'success', title: 'Refunded', description: `${money(value)} by ${method}.` });
    } catch (e) {
      if (!isApiError(e, 'NETWORK')) key.reset();
      setError(errorMessage(e));
      conflict(e);
      throw e;
    }
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Refund"
      description="Refunds are recorded as new entries; nothing already recorded changes."
      confirmLabel={value > 0 ? `Refund ${money(value)}` : 'Refund'}
      confirmDisabledReason={online ? undefined : OFFLINE_REASON}
      confirmVariant="dark"
      confirmIcon={<Undo2 className="size-4" />}
      onConfirm={confirm}
    >
      <div className="flex flex-col gap-4 text-fg">
        <RadioGroup legend="Refund from" options={options.map((o) => ({ value: o.value, label: o.label, description: `Up to ${money(o.max)}` }))} value={kind} onValueChange={(k) => { key.reset(); setKind(k); setAmount(null); }} />
        <div className="grid gap-3 sm:grid-cols-2">
          <StoreMoneyField label="Amount" value={amount} onChange={(v) => { key.reset(); setAmount(v); }} max={max} hint={`Up to ${money(max)}.`} required error={submitted && value <= 0 ? 'Enter an amount above zero.' : undefined} />
          <MethodField value={method} onChange={setMethod} methods={settings.paymentMethods} />
        </div>
        <FormField label="Reason" required error={submitted && reason.trim().length < 3 ? 'Say why this is refunded.' : undefined}>
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        </FormField>
        <p className="text-sm text-fg-subtle">
          Held now: <StoreMoney amount={b.depositHeld} /> deposit, <StoreMoney amount={Math.max(0, cashPaid)} /> paid.
        </p>
        {error && <Alert tone="error" title="Not refunded">{error}</Alert>}
      </div>
    </ConfirmDialog>
  );
}
