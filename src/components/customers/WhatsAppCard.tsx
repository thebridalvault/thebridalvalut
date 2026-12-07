'use client';

import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { usePosSettings } from '@/components/bookings/shared';
import { MessageStatusBadge } from '@/components/notifications/WhatsAppStatus';
import { useStore } from '@/components/settings/StoreProvider';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useOnline } from '@/hooks/useOnline';
import { invalidate, useQuery } from '@/hooks/useQuery';
import { consentText, NOTIFICATION_TYPE_LABEL, type ConsentSource, type OptOutReason } from '@/lib/notifications/constants';
import { api, errorMessage, type CustomerProfile } from '@/services';
import { fieldErrors } from '@/services/errors';
import { afterCustomerChange } from './shared';

const SOURCE: Record<ConsentSource, string> = { pos: 'at the till', admin: 'on the customer page', kiosk: 'on the kiosk' };
const OPT_OUT: Record<OptOutReason, string> = { customer_stop: 'The customer replied STOP', staff: 'Turned off by staff', unreachable: 'WhatsApp couldn’t reach the number' };

/**
 * WhatsApp consent on the customer page (docs/whatsapp/plan.md §7): on or off, since when and
 * how, the number it is for (last four digits), the latest messages, and turning it on (after
 * asking the customer, with another number if they want) or off. Every change is audited.
 */
export function WhatsAppCard({ profile }: { profile: CustomerProfile }) {
  const c = profile.customer;
  const wa = c.whatsapp;
  const online = useOnline();
  const { toast } = useToast();
  const { instant } = useStore();
  const pos = usePosSettings();
  const messages = useQuery(`wa:customer:${c.id}`, () => api.notifications.list({ customerId: c.id, pageSize: 3 }));
  const [asking, setAsking] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const storeName = pos.data?.storeName ?? 'the store';

  async function save(optIn: boolean) {
    setSaving(true);
    setError(undefined);
    try {
      const p = await api.customers.setWhatsApp(c.id, { optIn, ...(optIn && phone.trim() ? { phone: phone.trim() } : {}) });
      afterCustomerChange(p);
      void invalidate('wa:');
      setAsking(false);
      toast({ tone: 'success', title: optIn ? 'WhatsApp turned on' : 'WhatsApp turned off', description: optIn ? 'Bills and reminders go on WhatsApp from now on.' : 'Queued messages were cancelled.' });
    } catch (e) {
      const fields = fieldErrors(e);
      setError(fields['whatsapp.phone'] ?? fields.phone ?? errorMessage(e));
      throw e;
    } finally {
      setSaving(false);
    }
  }

  const on = Boolean(wa?.optIn);
  return (
    <Card padding="md">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
          <MessageCircle className="size-4" aria-hidden="true" /> WhatsApp
        </h2>
        <Button variant="ghost" size="sm" onClick={() => (on ? setStopping(true) : (setAgreed(false), setPhone(''), setError(undefined), setAsking(true)))} disabled={!online} disabledReason="You’re offline. This needs a connection.">
          {on ? 'Turn off' : 'Turn on'}
        </Button>
      </div>
      <div className="flex flex-col gap-1 text-sm">
        {on && wa ? (
          <>
            <p className="text-fg">
              On{wa.last4 ? ` for the number ending ${wa.last4}` : ''}
              {wa.separateNumber ? ' (not their phone)' : ''}.
            </p>
            {wa.optInAt && <p className="text-fg-secondary">Agreed {instant(wa.optInAt)}{wa.optInSource ? `, ${SOURCE[wa.optInSource]}` : ''}.</p>}
            {wa.status === 'unreachable' && <p className="font-medium text-warning-text">WhatsApp couldn’t reach this number. Check it with the customer, then turn it on again.</p>}
          </>
        ) : wa?.optOutAt ? (
          <p className="text-fg-secondary">
            Off since {instant(wa.optOutAt)}. {wa.optOutReason ? `${OPT_OUT[wa.optOutReason]}.` : ''}
          </p>
        ) : (
          <p className="text-fg-secondary">Not asked yet. Bills and reminders aren’t sent on WhatsApp until the customer agrees.</p>
        )}
        {(messages.data?.items.length ?? 0) > 0 && (
          <ul className="mt-2 flex flex-col gap-1 border-t border-line pt-2">
            {messages.data!.items.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-2">
                <span className="text-fg">{NOTIFICATION_TYPE_LABEL[n.type]}</span>
                <MessageStatusBadge status={n.status} />
                <span className="text-xs text-fg-subtle">{instant(n.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Modal
        open={asking}
        onOpenChange={setAsking}
        title="Turn on WhatsApp"
        description="Ask the customer first, then tick the box."
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsking(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="dark" loading={saving} disabled={!agreed} disabledReason="Tick that the customer agreed" onClick={() => void save(true).catch(() => undefined)}>
              Turn on
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Checkbox label="The customer agreed" description={consentText(storeName)} checked={agreed} onChange={(e) => setAgreed(e.currentTarget.checked)} />
          <FormField label="Another WhatsApp number (optional)" hint="Leave empty to use their phone. Add the country code if it isn’t local." error={error}>
            <Input type="tel" inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.currentTarget.value)} />
          </FormField>
        </div>
      </Modal>

      <ConfirmDialog
        open={stopping}
        onOpenChange={setStopping}
        title="Turn off WhatsApp for this customer?"
        description="No more bills or reminders go to them on WhatsApp, and any waiting now are cancelled."
        confirmLabel="Turn off"
        onConfirm={() => save(false)}
      />
    </Card>
  );
}
