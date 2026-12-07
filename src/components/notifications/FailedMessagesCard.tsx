'use client';

import { useState } from 'react';
import Link from 'next/link';
import { MessageCircleWarning } from 'lucide-react';
import { useStore } from '@/components/settings/StoreProvider';
import { Card } from '@/components/ui/Card';
import { useQuery } from '@/hooks/useQuery';
import { NOTIFICATION_TYPE_LABEL } from '@/lib/notifications/constants';
import { api } from '@/services';

/**
 * Dashboard: WhatsApp messages that failed in the last week (docs/whatsapp/plan.md §9), each with
 * the reason in plain words and a way to the booking, where it can be resent. Hidden when none.
 */
export function FailedMessagesCard({ onOpenBooking }: { onOpenBooking: (id: string) => void }) {
  const { instant } = useStore();
  const q = useQuery('wa:failed', () => api.notifications.list({ status: 'failed', pageSize: 5 }), { refreshInterval: 60_000 });
  const [week] = useState(() => Date.now() - 7 * 86_400_000);
  const items = (q.data?.items ?? []).filter((n) => Date.parse(n.failedAt ?? n.createdAt) >= week);
  if (!items.length) return null;
  return (
    <Card padding="md">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
          <MessageCircleWarning className="size-4 text-danger-text" aria-hidden="true" /> Messages that failed
        </h2>
        <Link href="/admin/notifications?status=failed" className="text-sm font-medium text-fg underline-offset-4 hover:underline">
          All messages
        </Link>
      </div>
      <ul className="flex flex-col divide-y divide-line text-sm">
        {items.map((n) => (
          <li key={n.id} className="flex flex-col gap-0.5 py-2">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-fg">{NOTIFICATION_TYPE_LABEL[n.type]}</span>
              {n.bookingId ? (
                <button type="button" className="tabular underline underline-offset-2" onClick={() => onOpenBooking(n.bookingId!)}>
                  {n.bookingNumber}
                </button>
              ) : null}
              <span className="text-fg-secondary">{n.customerName}</span>
              <span className="text-xs text-fg-subtle">{instant(n.failedAt ?? n.createdAt)}</span>
            </p>
            <p className="text-fg-secondary">{n.error?.text}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
