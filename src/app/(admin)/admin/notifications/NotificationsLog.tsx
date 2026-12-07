'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FilterBar, SelectFilter } from '@/components/admin/FilterBar';
import { PageHeader } from '@/components/admin/PageHeader';
import { LIST_PAGE_SIZE } from '@/components/admin/prefetch';
import { MessageStatusBadge } from '@/components/notifications/WhatsAppStatus';
import { usePaths } from '@/components/shells/paths';
import { useStore } from '@/components/settings/StoreProvider';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { usePagedList } from '@/hooks/usePagedList';
import { useQuery } from '@/hooks/useQuery';
import { NOTIFICATION_STATS_KEY } from '@/lib/query-keys';
import { NOTIFICATION_STATUSES, NOTIFICATION_TYPE_LABEL, NOTIFICATION_TYPES, type NotificationType } from '@/lib/notifications/constants';
import { api, errorMessage, type NotificationDTO, type NotificationListParams } from '@/services';

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'Every status' },
  { value: 'problem', label: 'Failed or not sent' },
  { value: 'failed', label: 'Failed' },
  { value: 'skipped', label: 'Not sent (skipped)' },
  { value: 'queued', label: 'Waiting' },
  { value: 'sent', label: 'Sent' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'read', label: 'Read' },
];
const TYPE_FILTERS = [{ value: '', label: 'Every message' }, ...NOTIFICATION_TYPES.map((t) => ({ value: t, label: NOTIFICATION_TYPE_LABEL[t] }))];

const validStatus = (s: string) => (s === 'problem' || s === 'skipped' || (NOTIFICATION_STATUSES as readonly string[]).includes(s) ? s : '');
const validType = (t: string) => ((NOTIFICATION_TYPES as readonly string[]).includes(t) ? t : '');

/**
 * Customer WhatsApp messages (docs/whatsapp/plan.md §9, §11): this month's counts by type (Meta bills
 * each delivered message, so this is the cost view), and every message with its status and the
 * reason it failed. A row opens its booking, where it can be resent.
 */
export function NotificationsLog({ initialStatus, initialType }: { initialStatus: string; initialType: string }) {
  const router = useRouter();
  const paths = usePaths();
  const { instant } = useStore();
  const [status, setStatus] = useState(validStatus(initialStatus));
  const [type, setType] = useState(validType(initialType));
  const filters = { status: (status || undefined) as NotificationListParams['status'], type: (type || undefined) as NotificationType | undefined };
  const list = usePagedList('notifications', filters, (args) => api.notifications.list(args), LIST_PAGE_SIZE.notifications);
  const stats = useQuery(NOTIFICATION_STATS_KEY, () => api.notifications.stats());

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries({ status, type })) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    const next = sp.toString();
    if (next !== window.location.search.slice(1)) window.history.replaceState(null, '', next ? `?${next}` : window.location.pathname);
  }, [status, type]);

  const columns: DataTableColumn<NotificationDTO>[] = [
    { id: 'when', header: 'When', cell: (n) => <span className="whitespace-nowrap tabular text-fg-secondary">{instant(n.sentAt ?? n.failedAt ?? n.createdAt)}</span> },
    { id: 'type', header: 'Message', cell: (n) => NOTIFICATION_TYPE_LABEL[n.type] },
    { id: 'customer', header: 'Customer', cell: (n) => n.customerName ?? '—' },
    { id: 'booking', header: 'Booking', cell: (n) => <span className="tabular">{n.bookingNumber ?? '—'}</span> },
    { id: 'to', header: 'To', cell: (n) => <span className="tabular text-fg-secondary">{n.phoneLast4 ? `•••• ${n.phoneLast4}` : '—'}</span> },
    { id: 'status', header: 'Status', cell: (n) => <MessageStatusBadge status={n.status} /> },
    { id: 'reason', header: 'Why', wrap: true, cell: (n) => <span className="text-fg-secondary">{n.error?.text ?? ''}</span> },
  ];

  const s = stats.data;
  return (
    <>
      <PageHeader title="Messages" description="Bills, receipts and reminders sent to customers on WhatsApp. Open a row to see the booking and resend." />
      <Card padding="md" className="mb-6">
        <h2 className="mb-3 text-sm font-semibold text-fg">This month{s ? ` (${s.month})` : ''}</h2>
        {s ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] text-sm tabular">
              <caption className="sr-only">Messages this month by type</caption>
              <thead>
                <tr className="text-left text-fg-secondary">
                  <th scope="col" className="py-1 font-medium">Message</th>
                  {['Total', 'Delivered', 'Read', 'Failed', 'Not sent', 'Billable'].map((h) => (
                    <th key={h} scope="col" className="py-1 text-right font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {s.rows
                  .filter((r) => r.total > 0)
                  .map((r) => (
                    <tr key={r.type}>
                      <th scope="row" className="py-1 text-left font-normal">
                        {NOTIFICATION_TYPE_LABEL[r.type]}
                      </th>
                      {[r.total, r.delivered, r.read, r.failed, r.skipped, r.billable].map((v, i) => (
                        <td key={i} className="py-1 text-right">
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                <tr className="font-semibold">
                  <th scope="row" className="py-1 text-left">
                    All
                  </th>
                  {[s.totals.total, s.totals.delivered, s.totals.read, s.totals.failed, s.totals.skipped, s.totals.billable].map((v, i) => (
                    <td key={i} className="py-1 text-right">
                      {v}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
            <p className="mt-2 text-xs text-fg-subtle">Meta bills each delivered message by type and country; “Billable” counts the ones Meta reported as charged. Fewer reminders in Settings › WhatsApp cost less.</p>
          </div>
        ) : stats.error ? (
          <p className="text-sm text-danger-text">{errorMessage(stats.error)}</p>
        ) : (
          <p className="text-sm text-fg-secondary">Loading counts…</p>
        )}
      </Card>
      <FilterBar>
        <SelectFilter label="Status" value={status} onChange={setStatus} options={STATUS_FILTERS} />
        <SelectFilter label="Message" value={type} onChange={setType} options={TYPE_FILTERS} />
      </FilterBar>
      <DataTable
        caption="Customer messages"
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(n) => n.id}
        {...list.tableState}
        error={list.error ? { message: errorMessage(list.error), onRetry: list.reload } : null}
        pageSize={list.pageSize}
        manual={{ total: list.data?.total ?? 0, page: list.page, onPageChange: list.setPage }}
        onRowClick={(n) => n.bookingId && router.push(paths.booking(n.bookingId))}
        rowLabel={(n) => `${NOTIFICATION_TYPE_LABEL[n.type]}${n.bookingNumber ? ` for ${n.bookingNumber}` : ''}`}
        empty={
          status || type
            ? { title: 'No messages match', description: 'Nothing fits these filters.', action: <Button variant="ghost" size="sm" onClick={() => { setStatus(''); setType(''); }}>Clear filters</Button> }
            : { title: 'No messages yet', description: 'Bills and reminders appear here once WhatsApp is on in Settings.' }
        }
      />
    </>
  );
}

