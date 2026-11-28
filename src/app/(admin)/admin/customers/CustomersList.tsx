'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Copy, HandHelping } from 'lucide-react';
import { FilterBar, SearchFilter, SelectFilter } from '@/components/admin/FilterBar';
import { PageHeader } from '@/components/admin/PageHeader';
import { LIST_PAGE_SIZE } from '@/components/admin/prefetch';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePagedList } from '@/hooks/usePagedList';
import { api, errorMessage, type CustomerListFilter, type CustomerListItem } from '@/services';
import { usePaths } from '@/components/shells/paths';

const FILTERS: { value: '' | CustomerListFilter; label: string }[] = [
  { value: '', label: 'Everyone' },
  { value: 'upcoming', label: 'Upcoming booking' },
  { value: 'out', label: 'Has an item out' },
  { value: 'balance_due', label: 'Balance due' },
  { value: 'deposit_held', label: 'Deposit held' },
  { value: 'no_bookings', label: 'No bookings yet' },
];

/** AD-12 (Phase 7): customer directory with search by name or phone and filters (D-155). Staff use it too (D-140). */
export function CustomersList({ initialQuery, initialFilter }: { initialQuery: string; initialFilter: string }) {
  const paths = usePaths();
  const router = useRouter();
  const { day, instant } = useStore();
  const [search, setSearch] = useState(initialQuery);
  const [filter, setFilter] = useState(FILTERS.some((x) => x.value === initialFilter) ? initialFilter : '');
  const q = useDebouncedValue(search.trim(), 250);
  const list = usePagedList('customers', { q: q || undefined, filter: (filter || undefined) as CustomerListFilter | undefined }, (args) => api.customers.list(args), LIST_PAGE_SIZE.customers);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries({ q, filter })) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    const next = sp.toString();
    if (next !== window.location.search.slice(1)) window.history.replaceState(null, '', next ? `?${next}` : window.location.pathname);
  }, [q, filter]);

  const columns: DataTableColumn<CustomerListItem>[] = [
    {
      id: 'name',
      header: 'Name',
      cell: (c) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium">{c.name}</span>
          {c.duplicateCount > 0 && (
            <Badge tone="warning" size="sm" icon={<Copy />}>
              Possible duplicate
            </Badge>
          )}
        </span>
      ),
    },
    { id: 'phone', header: 'Phone', cell: (c) => <span className="whitespace-nowrap tabular">{c.phone ?? '—'}</span> },
    { id: 'email', header: 'Email', cell: (c) => <span className="text-fg-secondary">{c.email ?? '—'}</span> },
    { id: 'bookings', header: 'Bookings', align: 'right', cell: (c) => <span className="tabular">{c.bookingCount}</span> },
    {
      id: 'next',
      header: 'Next',
      cell: (c) =>
        c.hasItemOut ? (
          <Badge tone="info" size="sm" icon={<HandHelping />}>
            Out · due {c.nextDate ? day(c.nextDate) : ''}
          </Badge>
        ) : c.nextDate ? (
          <span className="whitespace-nowrap tabular">Pickup {day(c.nextDate)}</span>
        ) : (
          <span className="text-fg-subtle">—</span>
        ),
    },
    { id: 'balance', header: 'Balance due', align: 'right', cell: (c) => (c.balanceDue > 0 ? <StoreMoney amount={c.balanceDue} className="text-warning-text" /> : <span className="text-fg-subtle">—</span>) },
    { id: 'last', header: 'Last visit', align: 'right', cell: (c) => <span className="whitespace-nowrap text-fg-subtle">{c.lastVisitAt ? instant(c.lastVisitAt, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</span> },
  ];

  const filtered = Boolean(q || filter);

  return (
    <>
      <PageHeader title="Customers" description="Brides and families who have booked or bought. Open one for contact details, measurements, ID proofs and history." />
      <FilterBar>
        <SearchFilter label="Search" placeholder="Name, phone or email" value={search} onChange={setSearch} />
        <SelectFilter label="Show" value={filter} onChange={setFilter} options={FILTERS} />
      </FilterBar>
      <DataTable
        caption="Customers"
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(c) => c.id}
        {...list.tableState}
        error={list.error ? { message: errorMessage(list.error), onRetry: list.reload } : null}
        pageSize={list.pageSize}
        manual={{ total: list.data?.total ?? 0, page: list.page, onPageChange: list.setPage }}
        onRowClick={(c) => router.push(paths.customer(c.id))}
        rowLabel={(c) => `Open ${c.name}`}
        empty={
          filtered
            ? {
                title: 'No customers match',
                description: q ? `Nobody matches “${q}”${filter ? ' with this filter' : ''}. Check the spelling or search by phone.` : 'Nobody fits this filter right now.',
                action: (
                  <Button variant="ghost" size="sm" onClick={() => { setSearch(''); setFilter(''); }}>
                    Clear filters
                  </Button>
                ),
              }
            : { title: 'No customers yet', description: 'Customers are created at checkout on the POS.' }
        }
      />
    </>
  );
}
