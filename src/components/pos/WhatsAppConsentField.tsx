'use client';

import { Checkbox } from '@/components/ui/Checkbox';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { consentText } from '@/lib/notifications/constants';
import type { CustomerDTO } from '@/services';

export interface WhatsAppChoice {
  optIn: boolean;
  /** Another number for WhatsApp; empty uses the customer's phone. */
  phone: string;
  /** Another number is being entered. */
  other: boolean;
  /** Staff changed something: it goes with the order as POS consent. */
  touched: boolean;
}

export const whatsappChoiceFor = (c: CustomerDTO | null): WhatsAppChoice => ({ optIn: Boolean(c?.whatsapp?.optIn && c.whatsapp.status === 'ok'), phone: '', other: false, touched: false });

/**
 * "Send bill and reminders on WhatsApp" at checkout (docs/whatsapp/plan.md §7). Ticked when the
 * customer already agreed; otherwise staff ask and tick it. The sentence names the store and says
 * it is an opt-in (WhatsApp policy). The number is the customer's phone unless another is entered;
 * the server checks it and records who took the consent and when.
 */
export function WhatsAppConsentField({ customer, storeName, value, onChange, error }: { customer: CustomerDTO; storeName: string; value: WhatsAppChoice; onChange: (v: WhatsAppChoice) => void; error?: string }) {
  const wa = customer.whatsapp;
  const set = (patch: Partial<WhatsAppChoice>) => onChange({ ...value, ...patch, touched: true });
  const number = wa?.last4 ? `the number ending ${wa.last4}` : 'the customer’s phone';
  return (
    <div className="flex flex-col gap-2">
      <Checkbox
        label="Send bill and reminders on WhatsApp"
        description={
          value.optIn ? (
            <>
              {consentText(storeName)} {value.other ? 'To the number below.' : `To ${number}.`}{' '}
              {!value.other && (
                <button type="button" className="font-medium text-fg underline underline-offset-2" onClick={() => set({ other: true })}>
                  Use another number
                </button>
              )}
            </>
          ) : wa?.status === 'unreachable' ? (
            'WhatsApp couldn’t reach this number last time. Check it with the customer, then tick to try again.'
          ) : wa?.optOutAt ? (
            'The customer stopped WhatsApp messages. Tick only if they ask to start again.'
          ) : (
            'Ask the customer first. Bills and reminders are then sent on WhatsApp.'
          )
        }
        checked={value.optIn}
        onChange={(e) => set({ optIn: e.currentTarget.checked })}
      />
      {value.optIn && value.other && (
        <FormField label="WhatsApp number" hint="With the country code if it isn’t a local number." error={error}>
          <Input type="tel" inputMode="tel" autoComplete="off" value={value.phone} onChange={(e) => set({ phone: e.currentTarget.value })} />
        </FormField>
      )}
    </div>
  );
}
