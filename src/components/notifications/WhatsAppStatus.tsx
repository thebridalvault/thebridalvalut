'use client';

import { useRef, useState } from 'react';
import { Ban, Check, CheckCheck, Clock, Eye, Loader2, MessageCircleWarning, RotateCw, XCircle, type LucideIcon } from 'lucide-react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { invalidate, useQuery } from '@/hooks/useQuery';
import { NOTIFICATION_STATUS_LABEL, NOTIFICATION_TYPE_LABEL, type NotificationStatus, type NotificationType } from '@/lib/notifications/constants';
import { api, errorMessage, isApiError, type NotificationDTO } from '@/services';

/*
 * WhatsApp message status for staff (docs/whatsapp/plan.md §9): a badge with an icon and words
 * (never colour alone), and the bill line on the POS confirmation that follows a message from
 * queued to read, with Resend. Printing stays the fallback.
 */

const STATUS_META: Record<NotificationStatus, { tone: BadgeTone; icon: LucideIcon }> = {
  queued: { tone: 'neutral', icon: Clock },
  sending: { tone: 'info', icon: Loader2 },
  sent: { tone: 'info', icon: Check },
  delivered: { tone: 'success', icon: CheckCheck },
  read: { tone: 'success', icon: Eye },
  failed: { tone: 'danger', icon: XCircle },
  skipped_no_consent: { tone: 'warning', icon: Ban },
  skipped_no_phone: { tone: 'warning', icon: MessageCircleWarning },
  skipped_not_allowed: { tone: 'neutral', icon: Ban },
  skipped_disabled: { tone: 'neutral', icon: Ban },
  cancelled: { tone: 'neutral', icon: Ban },
};

/** Short words for a badge; the full sentence is NOTIFICATION_STATUS_LABEL. */
const SHORT: Partial<Record<NotificationStatus, string>> = {
  skipped_no_consent: 'No consent',
  skipped_no_phone: 'No valid number',
  skipped_not_allowed: 'Test mode',
  skipped_disabled: 'WhatsApp off',
};

export function MessageStatusBadge({ status, size = 'sm' }: { status: NotificationStatus; size?: 'sm' | 'md' }) {
  const { tone, icon: Icon } = STATUS_META[status];
  return (
    <Badge tone={tone} size={size} icon={<Icon aria-hidden="true" />}>
      {SHORT[status] ?? NOTIFICATION_STATUS_LABEL[status]}
    </Badge>
  );
}

/** Still moving: queued, sending, or sent and waiting for "delivered". */
export const isInFlight = (s: NotificationStatus) => s === 'queued' || s === 'sending' || s === 'sent';

/** One sentence for the current state of a bill message. */
export function describeMessage(n: NotificationDTO): string {
  const to = n.phoneLast4 ? ` to the number ending ${n.phoneLast4}` : '';
  switch (n.status) {
    case 'queued':
      return n.attempts > 0 ? `Waiting to retry on WhatsApp${to}.` : `Sending on WhatsApp${to}…`;
    case 'sending':
      return `Sending on WhatsApp${to}…`;
    case 'sent':
      return `Sent on WhatsApp${to}.`;
    case 'delivered':
      return `Delivered on WhatsApp${to}.`;
    case 'read':
      return `Read on WhatsApp${to}.`;
    case 'failed':
      return n.error?.text ?? 'WhatsApp couldn’t send it.';
    default:
      return `${NOTIFICATION_STATUS_LABEL[n.status]}.`;
  }
}

/**
 * Resend with one Idempotency-Key per press of the button, kept until it answers: a double
 * click is one message. CONFLICT means one is already on its way.
 */
export function useResend(onDone?: () => void) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const key = useRef<string | null>(null);
  const resend = async (n: NotificationDTO) => {
    if (busy) return;
    key.current ??= crypto.randomUUID();
    setBusy(n.id);
    try {
      await api.notifications.resend(n.id, { idempotencyKey: key.current });
      toast({ tone: 'success', title: 'Resending on WhatsApp', description: `${NOTIFICATION_TYPE_LABEL[n.type]} with the amounts as they are now.` });
      void invalidate('wa:');
      onDone?.();
    } catch (e) {
      toast({ tone: isApiError(e) && e.code === 'CONFLICT' ? 'info' : 'error', title: 'Not resent', description: errorMessage(e) });
    } finally {
      key.current = null;
      setBusy(null);
    }
  };
  return { resend, busy };
}

const BILL_POLL_MS = 3_000;
/** Stop following after this long; the booking's timeline still shows the outcome. */
const BILL_FOLLOW_MS = 2 * 60_000;

/** "Bill sent on WhatsApp to the number ending 1234 · Delivered", live, on the POS confirmation. */
export function BillMessageStatus({ orderId, type }: { orderId: string; type: Extract<NotificationType, 'sale_bill' | 'rental_bill'> }) {
  const [since] = useState(() => Date.now());
  const pick = (items?: NotificationDTO[]) => items?.filter((n) => n.type === type).at(0);
  // Follows the message until it settles (or for two minutes), then stops polling.
  const q = useQuery(`wa:order:${orderId}`, () => api.notifications.list({ orderId, pageSize: 5 }), {
    refreshInterval: (data) => {
      const n = pick(data?.items);
      return n && isInFlight(n.status) && Date.now() - since < BILL_FOLLOW_MS ? BILL_POLL_MS : 0;
    },
  });
  const latest = pick(q.data?.items);
  const { resend, busy } = useResend(q.reload);

  if (!latest) return q.pending ? <p className="text-sm text-fg-secondary">Checking WhatsApp…</p> : null;
  const canResend = !isInFlight(latest.status) || latest.status === 'sent';
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-surface-muted px-3 py-2 text-sm">
      <MessageStatusBadge status={latest.status} />
      <p className="min-w-0 flex-1 text-fg-secondary" aria-live="polite">
        {describeMessage(latest)}
      </p>
      {canResend && latest.status !== 'skipped_disabled' && (
        <Button variant="ghost" size="sm" leftIcon={<RotateCw className="size-4" />} loading={busy === latest.id} onClick={() => void resend(latest)}>
          Resend
        </Button>
      )}
    </div>
  );
}
