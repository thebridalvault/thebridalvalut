'use client';

import { CheckCircle2, MessageCircle } from 'lucide-react';
import { useStore } from '@/components/settings/StoreProvider';
import { ButtonLink } from '@/components/ui/Button';
import type { InviteLink } from '@/services';
import { inviteMessage, whatsappChatUrl } from '@/lib/whatsapp';

/**
 * What happened to the invite on WhatsApp (D-320). When it wasn't sent automatically (WhatsApp
 * not set up, or the send failed), a button opens WhatsApp with the message filled in.
 */
export function WhatsAppInvite({ name, phone, link }: { name: string; phone?: string; link: InviteLink }) {
  const { settings } = useStore();
  if (!phone) return <p className="text-sm text-fg-subtle">There’s no mobile number on file, so it wasn’t sent on WhatsApp.</p>;
  if (link.whatsapp === 'sent') {
    return (
      <p className="flex items-center gap-2 text-sm text-fg-secondary">
        <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
        Also sent on WhatsApp to <span className="font-medium text-fg tabular-nums">{phone}</span>.
      </p>
    );
  }
  const text = inviteMessage({ name, storeName: settings?.storeName ?? 'the store', url: link.url });
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-fg-secondary">
        {link.whatsapp === 'failed' ? 'WhatsApp didn’t go through.' : 'It wasn’t sent on WhatsApp automatically.'} You can send it to{' '}
        <span className="font-medium text-fg tabular-nums">{phone}</span> yourself.
      </p>
      <ButtonLink href={whatsappChatUrl(phone, text)} target="_blank" rel="noopener noreferrer" variant="outline" size="sm" leftIcon={<MessageCircle className="size-4" />}>
        Open WhatsApp
      </ButtonLink>
    </div>
  );
}
