'use client';

import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { MoneyInput } from '@/components/ui/DecimalInput';
import { IconButton } from '@/components/ui/IconButton';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { isCashMethod } from '@/lib/pricing';
import { usePos } from './PosContext';

export interface TenderState {
  id: number;
  method: string;
  /** Null = whatever is still due (follows the total as the cart changes). */
  amount: number | null;
  /** Cash handed over, for change. */
  received: number | null;
}

export const firstTender = (methods: string[]): TenderState[] => [{ id: 1, method: methods[0] ?? '', amount: null, received: null }];

/** Explicit amounts first; the last tender left on "auto" takes what's still due. */
export function resolveTenders(tenders: TenderState[], due: number) {
  const explicit = tenders.reduce((n, t) => n + (t.amount ?? 0), 0);
  const resolved = tenders.map((t, i) => ({ ...t, value: t.amount ?? (i === tenders.length - 1 ? Math.max(0, due - explicit) : 0) }));
  return {
    resolved,
    explicit,
    paying: resolved.reduce((n, t) => n + t.value, 0),
    cashShort: resolved.some((t) => isCashMethod(t.method) && t.received !== null && t.received < t.value),
  };
}

/**
 * One bill's tenders (D-191): method, amount, cash received and change, split over up to four
 * methods. The sale bill and the rental booking each have their own; with two on screen, `bill`
 * names which one each control belongs to.
 */
export function PaymentBlock({ bill, due, tenders, onChange, amountId }: { bill?: string; due: number; tenders: TenderState[]; onChange: (next: TenderState[]) => void; amountId: string }) {
  const { settings, money } = usePos();
  const methods = settings.paymentMethods;
  const { resolved, explicit } = resolveTenders(tenders, due);
  const update = (id: number, patch: Partial<TenderState>) => onChange(tenders.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const named = (label: string) => (bill ? `${bill}: ${label.toLowerCase()}` : label);

  return (
    <div className="flex flex-col gap-2">
      {resolved.map((t, i) => (
        <div key={t.id} className="flex flex-col gap-2 rounded-md border border-line p-2.5">
          <div className="flex items-center gap-2">
            <SegmentedControl label={named(`Payment method ${i + 1}`)} value={t.method} onValueChange={(m) => update(t.id, { method: m, received: null })} options={methods.map((m) => ({ value: m, label: m }))} className="flex-wrap" />
            {tenders.length > 1 && <IconButton label={named(`Remove payment ${i + 1}`)} icon={<Trash2 />} size="sm" variant="ghost" className="ml-auto" onClick={() => onChange(tenders.filter((x) => x.id !== t.id))} />}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-fg-secondary">
              Amount
              <MoneyInput
                id={i === 0 ? amountId : undefined}
                currency={settings.currency}
                minorDigits={settings.currencyMinorDigits}
                locale={settings.locale}
                value={t.value}
                onValueChange={(v) => update(t.id, { amount: v ?? 0 })}
                aria-label={named(`Amount for payment ${i + 1}`)}
              />
            </label>
            {isCashMethod(t.method) && (
              <label className="flex flex-col gap-1 text-xs font-medium text-fg-secondary">
                Cash received
                <MoneyInput currency={settings.currency} minorDigits={settings.currencyMinorDigits} locale={settings.locale} value={t.received} onValueChange={(v) => update(t.id, { received: v })} aria-label={named('Cash received')} />
              </label>
            )}
          </div>
          {isCashMethod(t.method) && t.received !== null && t.received >= t.value && (
            <p className="text-base font-semibold tabular text-fg" aria-live="polite">
              Change due: {money(t.received - t.value)}
            </p>
          )}
          {t.amount !== null && i === tenders.length - 1 && (
            <Button size="sm" variant="ghost" lift={false} onClick={() => update(t.id, { amount: null })} className="self-start">
              Pay the full {money(Math.max(0, due - (explicit - t.amount)))}
            </Button>
          )}
        </div>
      ))}
      {tenders.length < 4 && methods.length > 1 && (
        <Button
          size="sm"
          variant="ghost"
          lift={false}
          leftIcon={<Plus className="size-4" />}
          className="self-start"
          onClick={() =>
            // Freeze the current amounts, then let the new tender take what's left.
            onChange([...tenders.map((x, i) => ({ ...x, amount: x.amount ?? resolved[i]!.value })), { id: Math.max(...tenders.map((x) => x.id)) + 1, method: methods.find((m) => m !== tenders.at(-1)?.method) ?? methods[0]!, amount: null, received: null }])
          }
        >
          Split payment
        </Button>
      )}
    </div>
  );
}
