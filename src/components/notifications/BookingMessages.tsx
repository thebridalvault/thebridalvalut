'use client';

import { MessageCircle, MessageCircleReply, RotateCw } from 'lucide-react';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useQuery } from '@/hooks/useQuery';
import { NOTIFICATION_TYPE_LABEL } from '@/lib/notifications/constants';
import { api, errorMessage, type BookingMessages as Messages, type NotificationDTO } from '@/services';
import { MessageStatusBadge, describeMessage, useResend } from './WhatsAppStatus';

/*
 * The booking's WhatsApp messages (docs/whatsapp/plan.md §9): each message with its status and
 * time, the amounts the customer was told, the failure in plain words, Resend; and what the
 * customer wrote back ("Customer replied"). Follows a message while it is on its way.
 */

/** The amounts sent, in the order the customer read them; `daysLate` is a count, the rest money. */
const AMOUNT_LABEL: Record<string, string> = {
  amount: 'Received',
  total: 'Total',
  paid: 'Paid',
  balanceDue: 'Balance due',
  deposit: 'Deposit',
  daysLate: 'Days late',
  lateFeePerDay: 'Late fee per day',
  lateFeesSoFar: 'Late fees so far',
  totalDueNow: 'Total due now',
  lateFees: 'Late fees',
  damageCharges: 'Damage charges',
  depositRefunded: 'Deposit refunded',
  finalBalance: 'Final balance',
  refund: 'Refund',
};

const POLL_MS = 5_000;
const RECENT_MS = 2 * 60_000;

/** Worth polling: going out now, or sent in the last two minutes and not yet delivered. */
function moving(n: NotificationDTO, now: number) {
  if (n.status === 'sending') return true;
  if (n.status === 'queued') return !n.nextAttemptAt || Date.parse(n.nextAttemptAt) - now < 60_000;
  return n.status === 'sent' && now - Date.parse(n.sentAt ?? n.createdAt) < RECENT_MS;
}

export const bookingMessagesKey = (bookingId: string) => `wa:booking:${bookingId}`;

export function BookingMessages({ bookingId }: { bookingId: string }) {
  const { instant } = useStore();
  const q = useQuery<Messages>(bookingMessagesKey(bookingId), () => api.notifications.forBooking(bookingId), {
    refreshInterval: (data) => (data?.notifications.some((n) => moving(n, Date.now())) ? POLL_MS : 0),
  });
  const { resend, busy } = useResend(q.reload);
  const data = q.data;

  return (
    <Card padding="md">
      <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-fg">
        <MessageCircle className="size-4" aria-hidden="true" /> WhatsApp messages
        {data?.replies.some((r) => !r.seen) && (
          <Badge tone="info" size="sm" icon={<MessageCircleReply aria-hidden="true" />}>
            Customer replied
          </Badge>
        )}
      </h2>
      {!data && q.error ? (
        <EmptyState tone="error" title="Messages didn’t load" description={errorMessage(q.error)} action={<Button variant="outline" size="sm" onClick={q.reload}>Try again</Button>} />
      ) : !data ? (
        <Skeleton shape="text" lines={3} />
      ) : data.notifications.length === 0 && data.replies.length === 0 ? (
        <p className="text-sm text-fg-secondary">No messages yet. The bill and reminders show here once they go out.</p>
      ) : (
        <ol className="flex flex-col divide-y divide-line text-sm" aria-live="polite">
          {[
            ...data.notifications.map((n) => ({ at: n.createdAt, n })),
            ...data.replies.map((r) => ({ at: r.at, r })),
          ]
            .sort((a, b) => a.at.localeCompare(b.at))
            .map((item) =>
              'n' in item ? (
                <MessageRow key={item.n.id} n={item.n} when={instant(item.n.readAt ?? item.n.deliveredAt ?? item.n.sentAt ?? item.n.failedAt ?? item.n.createdAt)} busy={busy === item.n.id} onResend={() => void resend(item.n)} />
              ) : (
                <li key={item.r.id} className="flex flex-col gap-1 py-3">
                  <p className="flex flex-wrap items-center gap-2">
                    <Badge tone={item.r.optOut ? 'warning' : 'info'} size="sm" icon={<MessageCircleReply aria-hidden="true" />}>
                      {item.r.optOut ? 'Customer opted out' : 'Customer replied'}
                    </Badge>
                    <span className="text-fg-secondary">{instant(item.r.at)}</span>
                  </p>
                  {item.r.text ? <p className="whitespace-pre-line text-fg">“{item.r.text}”</p> : <p className="text-fg-secondary">A {item.r.type} message (not text).</p>}
                </li>
              )
            )}
        </ol>
      )}
    </Card>
  );
}

function MessageRow({ n, when, busy, onResend }: { n: NotificationDTO; when: string; busy: boolean; onResend: () => void }) {
  const amounts = Object.entries(n.amounts ?? {}).filter(([k]) => AMOUNT_LABEL[k]);
  const canResend = n.status !== 'queued' && n.status !== 'sending' && n.status !== 'skipped_disabled';
  return (
    <li className="flex flex-col gap-1.5 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-fg">{NOTIFICATION_TYPE_LABEL[n.type]}</span>
        <MessageStatusBadge status={n.status} />
        <span className="text-fg-secondary">{when}</span>
        {n.resendOf && <span className="text-fg-secondary">· resent{n.createdBy ? ` by ${n.createdBy.name}` : ''}</span>}
        {canResend && (
          <Button variant="ghost" size="sm" className="ml-auto" leftIcon={<RotateCw className="size-4" />} loading={busy} onClick={onResend}>
            Resend
          </Button>
        )}
      </div>
      <p className="text-fg-secondary">{describeMessage(n)}</p>
      {amounts.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-0.5 tabular sm:grid-cols-3">
          {amounts.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2">
              <dt className="text-fg-subtle">{AMOUNT_LABEL[k]}</dt>
              <dd className="text-fg">{k === 'daysLate' ? v : <StoreMoney amount={v} />}</dd>
            </div>
          ))}
        </dl>
      )}
      {n.emailFallback && <p className="text-xs text-fg-subtle">Email instead: {n.emailFallback.status === 'sent' ? 'sent' : n.emailFallback.status === 'no_email' ? 'no email on file' : 'failed'}.</p>}
    </li>
  );
}
