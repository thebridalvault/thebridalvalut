'use client';

import { useEffect, useState } from 'react';
import { FilterBar, SearchFilter, SelectFilter } from '@/components/admin/FilterBar';
import { ORDER_STATUS, OrderDrawer } from '@/components/admin/OrderDrawer';
import { PageHeader } from '@/components/admin/PageHeader';
import { LIST_PAGE_SIZE } from '@/components/admin/prefetch';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePagedList } from '@/hooks/usePagedList';
import { api, errorMessage, type OrderKind, type OrderStatus, type OrderSummary } from '@/services';

const KINDS: { value: '' | OrderKind; label: string }[] = [
  { value: '', label: 'Sales and rentals' },
  { value: 'sale', label: 'Sales' },
  { value: 'rental', label: 'Rentals' },
];

const STATUSES: { value: '' | OrderStatus; label: string }[] = [
  { value: '', label: 'Any status' },
  ...(Object.entries(ORDER_STATUS) as [OrderStatus, { label: string }][]).map(([value, s]) => ({ value, label: s.label })),
];

/**
 * P-04 orders on the POS (D-212): every sale invoice and rental booking, newest first, searchable by
 * invoice, booking or receipt number or customer name (D-76). Opening one shows its summary.
 */
export function OrdersList({ initialQuery, initialKind, initialStatus }: { initialQuery: string; initialKind: string; initialStatus: string }) {
  const { instant } = useStore();
  const [search, setSearch] = useState(initialQuery);
  const [kind, setKind] = useState(KINDS.some((x) => x.value === initialKind) ? initialKind : '');
  const [status, setStatus] = useState(STATUSES.some((x) => x.value === initialStatus) ? initialStatus : '');
  const [open, setOpen] = useState<string | null>(null);
  const q = useDebouncedValue(search.trim(), 250);
  const filters = { q: q || undefined, kind: (kind || undefined) as OrderKind | undefined, status: (status || undefined) as OrderStatus | undefined };
  const list = usePagedList('orders', filters, (args) => api.orders.list(args), LIST_PAGE_SIZE.orders);

  // Filters live in the URL, so a reload or a shared link keeps them.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries({ q, kind, status })) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    const next = sp.toString();
    if (next !== window.location.search.slice(1)) window.history.replaceState(null, '', next ? `?${next}` : window.location.pathname);
  }, [q, kind, status]);

  const columns: DataTableColumn<OrderSummary>[] = [
    {
      id: 'number',
      header: 'Order',
      cell: (o) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium tabular">{o.number}</span>
          <Badge size="sm" tone="neutral">{o.kind === 'sale' ? 'Sale' : 'Rental'}</Badge>
        </span>
      ),
    },
    { id: 'customer', header: 'Customer', cell: (o) => o.customerName ?? <span className="text-fg-subtle">Walk-in</span> },
    { id: 'date', header: 'Date', cell: (o) => <span className="whitespace-nowrap tabular text-fg-secondary">{instant(o.createdAt)}</span> },
    { id: 'total', header: 'Total', align: 'right', cell: (o) => <StoreMoney amount={o.total} /> },
    { id: 'balance', header: 'Balance due', align: 'right', cell: (o) => (o.balanceDue > 0 ? <StoreMoney amount={o.balanceDue} className="text-warning-text" /> : <span className="text-fg-subtle">—</span>) },
    { id: 'status', header: 'Status', cell: (o) => <Badge size="sm" tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge> },
  ];

  const filtered = Boolean(q || kind || status);

  return (
    <>
      <PageHeader title="Orders" description="Sale invoices and rental bookings from the register, newest first. Open one for its lines and payments." />
      <FilterBar>
        <SearchFilter label="Search" placeholder="Invoice, booking, receipt or customer" value={search} onChange={setSearch} />
        <SelectFilter label="Show" value={kind} onChange={setKind} options={KINDS} />
        <SelectFilter label="Status" value={status} onChange={setStatus} options={STATUSES} />
      </FilterBar>
      <DataTable
        caption="Orders"
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(o) => o.id}
        {...list.tableState}
        error={list.error ? { message: errorMessage(list.error), onRetry: list.reload } : null}
        pageSize={list.pageSize}
        manual={{ total: list.data?.total ?? 0, page: list.page, onPageChange: list.setPage }}
        onRowClick={(o) => setOpen(o.id)}
        rowLabel={(o) => `Open ${o.kind === 'sale' ? 'invoice' : 'booking'} ${o.number}`}
        empty={
          filtered
            ? {
                title: 'No orders match',
                description: q ? `Nothing matches “${q}”. Check the number or search by customer name.` : 'No orders fit these filters.',
                action: (
                  <Button variant="ghost" size="sm" onClick={() => { setSearch(''); setKind(''); setStatus(''); }}>
                    Clear filters
                  </Button>
                ),
              }
            : { title: 'No orders yet', description: 'Orders appear here after a checkout on the register.' }
        }
      />
      <OrderDrawer orderId={open} onClose={() => setOpen(null)} />
    </>
  );
}
