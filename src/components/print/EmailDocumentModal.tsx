'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useOnline } from '@/hooks/useOnline';
import { api, errorMessage } from '@/services';
import { fieldErrors } from '@/services/errors';

/** What to email: a sale invoice, or a rental's receipt, or its booking slip / invoice without one (D-192). */
export type DocumentEmail = { orderId: string; receiptId?: string; document?: 'invoice'; title: string; address?: string };

/** POST /api/orders/[id]/email with an editable address (the customer's by default). */
export function EmailDocumentModal({ email, onClose }: { email: DocumentEmail; onClose: () => void }) {
  const online = useOnline();
  const { toast } = useToast();
  const [to, setTo] = useState(email.address ?? '');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function send() {
    setSending(true);
    setError(null);
    try {
      const r = await api.orders.email(email.orderId, { to: to.trim() || undefined, receiptId: email.receiptId, document: email.document });
      toast({ tone: 'success', title: `Queued for ${r.to}` });
      onClose();
    } catch (e) {
      setError(fieldErrors(e).to ?? errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      size="sm"
      title={email.title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button type="submit" form="email-document" variant="dark" loading={sending} loadingText="Sending" disabled={!online} disabledReason="You’re offline.">
            Send
          </Button>
        </>
      }
    >
      <form
        id="email-document"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <FormField label="Email address" error={error ?? undefined} hint={email.address ? 'The customer’s address. Change it to send elsewhere.' : 'This customer has no email on file.'}>
          <Input type="email" inputMode="email" value={to} onChange={(e) => setTo(e.target.value)} autoFocus />
        </FormField>
      </form>
    </Modal>
  );
}
