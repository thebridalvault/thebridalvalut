'use client';

import { useState } from 'react';
import { HandHelping, IdCard } from 'lucide-react';
import { useSession } from '@/components/auth/SessionProvider';
import { DateRange, Facts } from '@/components/admin/DetailParts';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Textarea } from '@/components/ui/Textarea';
import { useToast } from '@/components/ui/Toast';
import { useIdempotencyKey } from '@/hooks/useIdempotencyKey';
import { useOnline } from '@/hooks/useOnline';
import { OFFLINE_REASON } from '@/lib/booking-actions';
import type { IsoDay } from '@/lib/day';
import { api, errorMessage, isApiError, type BookingDetailResponse, type PosSettings } from '@/services';
import { MethodField, PhotoPicker, StoreMoneyField } from './fields';
import { afterBookingChange, bookingDates, useConflictReload } from './shared';
import { receiptToast } from '@/components/print/Receipts';

export interface FlowDialogProps {
  data: BookingDetailResponse;
  settings: PosSettings;
  /** Store-local today. */
  today: IsoDay;
  onClose: () => void;
}

/**
 * P-08 pickup (T4): photo ID check (required, D-145), the remaining rental balance and the
 * deposit, optional condition photos. Money still due blocks the handover unless an admin
 * overrides it with a reason (api-contract §1).
 */
export function PickupDialog({ data, settings, onClose }: FlowDialogProps) {
  const b = data.booking;
  const { session } = useSession();
  const isAdmin = session?.user.role === 'admin';
  const { money, day } = useStore();
  const online = useOnline();
  const { toast } = useToast();
  const key = useIdempotencyKey();
  const depositDue = Math.max(0, b.depositDue - b.depositHeld);
  const methods = settings.paymentMethods;

  const [idChecked, setIdChecked] = useState(false);
  const [idNote, setIdNote] = useState('');
  const [rental, setRental] = useState({ amount: b.balanceDue as number | null, method: methods[0] ?? '' });
  const [deposit, setDeposit] = useState({ amount: depositDue as number | null, method: methods[0] ?? '' });
  const [override, setOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const conflict = useConflictReload();

  const rentalPay = rental.amount ?? 0;
  const depositPay = deposit.amount ?? 0;
  const balanceLeft = b.balanceDue - rentalPay;
  const depositLeft = depositDue - depositPay;
  const shortfall = (settings.rental.requireFullPaymentAtPickup && balanceLeft > 0) || depositLeft > 0;
  const total = rentalPay + depositPay;

  const problems = [
    !idChecked && 'Check the customer’s photo ID.',
    shortfall && !override && (isAdmin ? 'Collect what’s due, or hand over with money still due.' : 'Collect the full balance and deposit. Only an admin can make an exception.'),
    override && overrideReason.trim().length < 3 && 'Say why the money can wait.',
    (rentalPay > 0 && !rental.method) || (depositPay > 0 && !deposit.method) ? 'Choose how each payment is made.' : false,
    uploading && 'Wait for the photos to finish uploading.',
  ].filter(Boolean) as string[];

  async function confirm() {
    setSubmitted(true);
    if (problems.length) return;
    setSaving(true);
    setError(null);
    const payments = [
      ...(rentalPay > 0 ? [{ kind: 'rental' as const, method: rental.method, amount: rentalPay }] : []),
      ...(depositPay > 0 ? [{ kind: 'deposit' as const, method: deposit.method, amount: depositPay }] : []),
    ];
    try {
      const res = await api.bookings.pickup(b.id, { payments, checklist: { idChecked, idNote: idNote.trim() || undefined }, overrideBalance: shortfall && override, overrideReason: override ? overrideReason.trim() : undefined, photos, note: note.trim() || undefined }, { idempotencyKey: key.get() });
      key.reset();
      afterBookingChange(res);
      toast({ tone: 'success', title: 'Picked up', description: `${b.customer.name} has ${b.lines.length === 1 ? 'the item' : `${b.lines.length} items`}. Due back ${day(bookingDates(res.booking).end, { weekday: 'short', day: 'numeric', month: 'short' })}.`, ...receiptToast(res, settings) });
      onClose();
    } catch (e) {
      // A refused attempt didn't record anything; a changed form is a new attempt.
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
      size="lg"
      title={`Pickup · ${b.bookingNumber}`}
      description={`${b.customer.name} is collecting ${b.lines.length === 1 ? '1 item' : `${b.lines.length} items`}.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" leftIcon={<HandHelping className="size-4" />} loading={saving} loadingText="Saving…" onClick={() => void confirm()} disabled={!online} disabledReason={OFFLINE_REASON}>
            {total > 0 ? `Confirm pickup · collect ${money(total)}` : 'Confirm pickup'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6 text-fg">
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line text-sm">
          {b.lines.map((l, i) => (
            <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2">
              <span className="font-medium">
                {l.name}
                {l.qty > 1 && <span className="text-fg-secondary"> × {l.qty}</span>}
              </span>
              <span className="text-fg-secondary">
                <DateRange start={l.startDate} end={l.endDate} />
              </span>
            </li>
          ))}
        </ul>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 flex items-center gap-2 text-sm font-semibold">
            <IdCard className="size-4" aria-hidden="true" />
            ID check
          </legend>
          <Checkbox
            label={`I checked ${b.customer.name}’s photo ID and it matches this booking`}
            description="Required before anything leaves the store."
            checked={idChecked}
            onChange={(e) => setIdChecked(e.target.checked)}
            error={submitted && !idChecked ? 'Check the photo ID first.' : undefined}
          />
          <FormField label="ID note" hint="Optional, e.g. the document type. Don’t type the full ID number.">
            <Input value={idNote} onChange={(e) => setIdNote(e.target.value)} maxLength={120} />
          </FormField>
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-semibold">Payment</legend>
          <Facts
            rows={[
              ['Rental balance due', <StoreMoney key="b" amount={b.balanceDue} />],
              ['Security deposit due', <StoreMoney key="d" amount={depositDue} />],
            ]}
          />
          {b.balanceDue > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              <StoreMoneyField label="Rental collected now" value={rental.amount} onChange={(v) => setRental((r) => ({ ...r, amount: v }))} max={b.balanceDue} hint={settings.rental.requireFullPaymentAtPickup ? `Up to ${money(b.balanceDue)}.` : `Up to ${money(b.balanceDue)}. Or leave some for the return.`} />
              <MethodField value={rental.method} onChange={(m) => setRental((r) => ({ ...r, method: m }))} methods={methods} />
            </div>
          )}
          {depositDue > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              <StoreMoneyField label="Deposit collected now" value={deposit.amount} onChange={(v) => setDeposit((d) => ({ ...d, amount: v }))} max={depositDue} hint="Held until the items come back." />
              <MethodField value={deposit.method} onChange={(m) => setDeposit((d) => ({ ...d, method: m }))} methods={methods} />
            </div>
          )}
          {b.balanceDue === 0 && depositDue === 0 && <p className="text-sm text-fg-secondary">Everything is paid. Nothing to collect.</p>}
          {shortfall && (
            <Alert tone="warning" title={`${money(Math.max(0, balanceLeft) + Math.max(0, depositLeft))} would still be due`}>
              {settings.rental.requireFullPaymentAtPickup ? 'The store collects the full balance and the deposit at pickup.' : 'The deposit is collected at pickup.'}
              {isAdmin ? (
                <div className="mt-2 flex flex-col gap-2">
                  <Checkbox label="Hand over with money still due" description="Admin only. Recorded in the booking history." checked={override} onChange={(e) => setOverride(e.target.checked)} />
                  {override && (
                    <FormField label="Why can it wait?" required error={submitted && overrideReason.trim().length < 3 ? 'Say why the money can wait.' : undefined}>
                      <Textarea rows={2} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} maxLength={300} />
                    </FormField>
                  )}
                </div>
              ) : (
                <span> Only an admin can hand over with money still due.</span>
              )}
            </Alert>
          )}
        </fieldset>

        <PhotoPicker label="Condition photos" value={photos} onChange={setPhotos} onBusy={setUploading} />

        <FormField label="Note" hint="Optional, e.g. alterations agreed or accessories handed over.">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </FormField>

        {submitted && problems.length > 0 && (
          <Alert tone="error" title="Before confirming">
            <ul className="list-disc pl-5">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Alert>
        )}
        {error && <Alert tone="error" title="The pickup wasn’t saved">{error}</Alert>}
      </div>
    </Modal>
  );
}
