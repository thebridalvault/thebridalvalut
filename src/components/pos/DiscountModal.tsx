'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { MoneyInput, PercentInput } from '@/components/ui/DecimalInput';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { discountAmount, staffDiscountLimit } from '@/lib/pricing';
import { usePosCart } from '@/stores/usePosCart';
import { usePos } from './PosContext';

/**
 * Cart discount (D-124): an amount or a percentage of the subtotal, split over the lines.
 * Permission (api-contract §1, OQ-15): Admin any amount; Staff up to staffMaxDiscountPercent.
 */
export function DiscountModal({ open, onOpenChange, subtotal }: { open: boolean; onOpenChange: (open: boolean) => void; subtotal: number }) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} size="sm" title="Discount" description="Applies to the whole cart, before tax. Deposits are never discounted.">
      {open && <DiscountForm subtotal={subtotal} onDone={() => onOpenChange(false)} />}
    </Modal>
  );
}

function DiscountForm({ subtotal, onDone }: { subtotal: number; onDone: () => void }) {
  const { settings, money, isAdmin } = usePos();
  const current = usePosCart((s) => s.discount);
  const setDiscount = usePosCart((s) => s.setDiscount);
  const [type, setType] = useState<'amount' | 'percent'>(current?.type ?? 'percent');
  const [value, setValue] = useState<number | null>(current?.value ?? null);
  const [reason, setReason] = useState(current?.reason ?? '');
  const limit = isAdmin ? subtotal : staffDiscountLimit(subtotal, settings.staffMaxDiscountPercent);
  const amount = value === null ? 0 : discountAmount({ type, value }, subtotal);
  const error =
    value === null || value === 0
      ? null
      : type === 'percent' && value > 10_000
        ? 'Use 100% or less.'
        : type === 'amount' && value > subtotal
          ? `That’s more than the subtotal of ${money(subtotal)}.`
          : amount > limit
            ? `Staff can give up to ${settings.staffMaxDiscountPercent}% (${money(limit)}). Ask an admin for more.`
            : null;

  function apply() {
    if (error) return;
    setDiscount(value ? { type, value, reason: reason.trim() || undefined } : null);
    onDone();
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
      className="flex flex-col gap-4"
    >
      <SegmentedControl
        label="Discount type"
        value={type}
        onValueChange={(t) => {
          setType(t);
          setValue(null);
        }}
        options={[
          { value: 'percent', label: 'Percentage' },
          { value: 'amount', label: 'Amount' },
        ]}
      />
      <FormField label={type === 'percent' ? 'Percentage off' : 'Amount off'} error={error ?? undefined} hint={isAdmin ? `Subtotal ${money(subtotal)}.` : `Your limit: ${settings.staffMaxDiscountPercent}% (${money(limit)}).`}>
        {type === 'percent' ? (
          <PercentInput value={value} onValueChange={setValue} autoFocus />
        ) : (
          <MoneyInput currency={settings.currency} minorDigits={settings.currencyMinorDigits} locale={settings.locale} value={value} onValueChange={setValue} autoFocus />
        )}
      </FormField>
      <FormField label="Reason" hint="Optional. Saved with the order.">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="e.g. Repeat customer" />
      </FormField>
      <p className="text-sm text-fg-secondary tabular" aria-live="polite">
        {amount > 0 && !error ? `Takes ${money(amount)} off. New subtotal ${money(subtotal - amount)}.` : ' '}
      </p>
      <div className="flex justify-between gap-2 border-t border-line pt-4">
        {current ? (
          <Button
            variant="ghost"
            onClick={() => {
              setDiscount(null);
              onDone();
            }}
          >
            Remove discount
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" variant="dark" disabled={Boolean(error)} disabledReason={error ?? undefined}>
            Apply
          </Button>
        </div>
      </div>
    </form>
  );
}
