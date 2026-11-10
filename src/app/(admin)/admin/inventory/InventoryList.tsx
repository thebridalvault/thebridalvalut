'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Archive, CalendarRange, CheckCircle2, Eye, FolderInput, LayoutGrid, MoreHorizontal, Pencil, Plus, Printer, Rows3, X } from 'lucide-react';
import { FilterBar, SearchFilter, SelectFilter } from '@/components/admin/FilterBar';
import { PageHeader } from '@/components/admin/PageHeader';
import { LIST_PAGE_SIZE } from '@/components/admin/prefetch';
import { CategoryDialog, DeactivateDialog, useActivateProducts, type ProductRef } from '@/components/inventory/ProductActions';
import { PRODUCT_STATUS, ProductStatusBadge } from '@/components/inventory/product-status';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Badge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { DateRangePicker, type DateRange } from '@/components/ui/DateRangePicker';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { Modal } from '@/components/ui/Modal';
import { Pager } from '@/components/ui/Pager';
import { ProductImage } from '@/components/ui/ProductImage';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { focusRing } from '@/components/ui/styles';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useOnline } from '@/hooks/useOnline';
import { usePagedList } from '@/hooks/usePagedList';
import { useQuery } from '@/hooks/useQuery';
import { useStoreToday } from '@/hooks/useStoreToday';
import { useStoredFlag } from '@/hooks/useStoredFlag';
import { cn } from '@/lib/cn';
import { api, errorMessage, type ProductDTO, type ProductStatus } from '@/services';

export interface InventoryFilters {
  q: string;
  category: string;
  mode: string;
  status: string;
  size: string;
  colour: string;
  from: string;
  to: string;
}

export const inventoryQuery = (f: InventoryFilters, q = f.q) => ({
  q: q || undefined,
  category: f.category || undefined,
  mode: (f.mode || undefined) as 'rent' | 'sale' | undefined,
  status: (f.status || undefined) as ProductStatus | undefined,
  size: f.size || undefined,
  colour: f.colour || undefined,
  availableFrom: f.from && f.to ? f.from : undefined,
  availableTo: f.from && f.to ? f.to : undefined,
});

const GRID_SIZES = '(min-width: 1536px) 16vw, (min-width: 1280px) 20vw, (min-width: 768px) 30vw, 50vw';

/** AD-02: browse inventory as a table or a photo grid, filter it, act on a selection. */
export function InventoryList({ initial }: { initial: InventoryFilters }) {
  const online = useOnline();
  const store = useStore();
  const today = useStoreToday(store.settings?.timezone);
  const [f, setF] = useState(initial);
  const set = (patch: Partial<InventoryFilters>) => setF((prev) => ({ ...prev, ...patch }));
  const q = useDebouncedValue(f.q.trim(), 250);
  const [grid, setGrid] = useStoredFlag('tbv:inventory-grid');
  const [selected, setSelected] = useState<Map<string, ProductRef>>(new Map());
  const [dialog, setDialog] = useState<null | { kind: 'deactivate' | 'category'; products: ProductRef[] }>(null);
  const [datesOpen, setDatesOpen] = useState(false);
  const activate = useActivateProducts();

  const cats = useQuery('categories', () => api.categories.list());
  const facets = useQuery('products-facets', () => api.products.facets());
  const catName = (id: string) => cats.data?.items.find((c) => c.id === id)?.name ?? '—';
  const list = usePagedList('products', inventoryQuery(f, q), (args) => api.products.list(args), LIST_PAGE_SIZE.products);
  const rows = list.data?.items ?? [];
  const filtered = Boolean(q || f.category || f.mode || f.status || f.size || f.colour || f.from);

  // Filters live in the URL so a link or a reload keeps them. replaceState doesn't re-render the
  // server page. Other params (e.g. the mock ?scenario=) are kept.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries({ ...f, q })) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    const next = sp.toString();
    if (next !== window.location.search.slice(1)) window.history.replaceState(null, '', next ? `?${next}` : window.location.pathname);
  }, [f, q]);

  /* ---------- selection ---------- */
  const pageIds = rows.map((p) => p.id);
  const pageSelected = pageIds.filter((id) => selected.has(id)).length;
  const toggle = (p: ProductDTO, on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (on) next.set(p.id, { id: p.id, name: p.name });
      else next.delete(p.id);
      return next;
    });
  const togglePage = (on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      for (const p of rows) {
        if (on) next.set(p.id, { id: p.id, name: p.name });
        else next.delete(p.id);
      }
      return next;
    });
  const chosen = [...selected.values()];
  const labelsHref = (ids: string[]) => `/admin/inventory/labels?ids=${ids.join(',')}`;

  function clearFilters() {
    setF({ q: '', category: '', mode: '', status: '', size: '', colour: '', from: '', to: '' });
  }

  const rowMenu = (p: ProductDTO) => (
    <Menu
      label={`Actions for ${p.name}`}
      trigger={(props) => <IconButton {...props} label={`Actions for ${p.name}`} icon={<MoreHorizontal />} size="sm" />}
      items={[
        { id: 'view', label: 'View', icon: <Eye className="size-4" />, href: `/admin/inventory/${p.id}` },
        { id: 'edit', label: 'Edit', icon: <Pencil className="size-4" />, href: `/admin/inventory/${p.id}/edit` },
        { id: 'label', label: 'Print label', icon: <Printer className="size-4" />, href: labelsHref([p.id]) },
        { type: 'separator', id: 'sep' },
        p.status === 'active'
          ? { id: 'deactivate', label: 'Deactivate', icon: <Archive className="size-4" />, disabled: !online, description: !online ? 'You’re offline.' : undefined, onSelect: () => setDialog({ kind: 'deactivate', products: [p] }) }
          : { id: 'activate', label: 'Activate', icon: <CheckCircle2 className="size-4" />, disabled: !online, description: !online ? 'You’re offline.' : undefined, onSelect: () => void activate([p]) },
      ]}
    />
  );

  const selectHeader = (
    <Checkbox
      compact
      label="Select every product on this page"
      checked={rows.length > 0 && pageSelected === rows.length}
      indeterminate={pageSelected > 0 && pageSelected < rows.length}
      onChange={(e) => togglePage(e.target.checked)}
      disabled={rows.length === 0}
    />
  );

  const columns: DataTableColumn<ProductDTO>[] = [
    {
      id: 'select',
      header: selectHeader,
      className: 'w-10',
      cell: (p) => <Checkbox compact label={`Select ${p.name}`} checked={selected.has(p.id)} onChange={(e) => toggle(p, e.target.checked)} />,
    },
    {
      id: 'name',
      header: 'Product',
      cell: (p) => (
        <span className="flex flex-col">
          <Link href={`/admin/inventory/${p.id}`} className={cn('self-start rounded-sm font-medium text-fg hover:underline', focusRing)}>
            {p.name}
          </Link>
          <span className="text-xs text-fg-subtle">
            <span className="tabular">{p.sku}</span>
            {p.barcode !== p.sku && <span className="tabular"> · {p.barcode}</span>}
            {[p.size, p.colour].filter(Boolean).length > 0 && ` · ${[p.size, p.colour].filter(Boolean).join(' · ')}`}
          </span>
        </span>
      ),
    },
    { id: 'category', header: 'Category', cell: (p) => <span className="text-fg-secondary">{catName(p.category)}</span> },
    { id: 'mode', header: 'For', cell: (p) => <ModeBadges p={p} /> },
    { id: 'price', header: 'Price', align: 'right', cell: (p) => <Prices p={p} /> },
    {
      id: 'stock',
      header: 'Usable / stock',
      align: 'right',
      cell: (p) => (
        <span className="tabular">
          {p.usableQty} / {p.stockQty}
        </span>
      ),
    },
    { id: 'status', header: 'Status', cell: (p) => <ProductStatusBadge status={p.status} /> },
    { id: 'actions', header: <span className="sr-only">Actions</span>, align: 'right', className: 'w-12', cell: rowMenu },
  ];

  const sizeOptions = [{ value: '', label: 'Any size' }, ...(facets.data?.sizes ?? []).map((v) => ({ value: v, label: v }))];
  const colourOptions = [{ value: '', label: 'Any colour' }, ...(facets.data?.colours ?? []).map((v) => ({ value: v, label: v }))];
  const empty = filtered
    ? { title: 'No products match these filters', description: f.from ? 'Nothing rentable is free for all of those dates. Try other dates or fewer filters.' : 'Try another name, SKU or barcode, or fewer filters.', action: <Button variant="ghost" size="sm" onClick={clearFilters}>Clear filters</Button> }
    : { title: 'Add your first product', description: 'Products you add appear here with their photo, barcode, prices and stock.', action: <ButtonLink href="/admin/inventory/new" size="sm" leftIcon={<Plus className="size-4" />}>Add product</ButtonLink> };

  return (
    <>
      <PageHeader
        title="Inventory"
        description={list.data ? `${list.data.total.toLocaleString(store.settings?.locale)} ${filtered ? 'matching' : ''} products for rent and sale.` : 'Dresses, jewellery and accessories for rent and sale.'}
        actions={
          <>
            <ButtonLink href="/admin/inventory/labels" variant="outline" leftIcon={<Printer className="size-4" />}>
              Labels
            </ButtonLink>
            <ButtonLink href="/admin/inventory/new" leftIcon={<Plus className="size-4" />}>
              Add product
            </ButtonLink>
          </>
        }
      />

      <FilterBar
        actions={
          <SegmentedControl
            label="View"
            value={grid ? 'grid' : 'table'}
            onValueChange={(v) => setGrid(v === 'grid')}
            options={[
              { value: 'table', label: 'Table' },
              { value: 'grid', label: 'Grid' },
            ]}
          />
        }
      >
        <SearchFilter label="Search" placeholder="Name, SKU or barcode" value={f.q} onChange={(v) => set({ q: v })} />
        <SelectFilter label="Category" value={f.category} onChange={(v) => set({ category: v })} options={[{ value: '', label: 'All categories' }, ...(cats.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
        <SelectFilter label="For" value={f.mode} onChange={(v) => set({ mode: v })} options={[{ value: '', label: 'Rent or sale' }, { value: 'rent', label: 'Rentable' }, { value: 'sale', label: 'For sale' }]} />
        <SelectFilter label="Status" value={f.status} onChange={(v) => set({ status: v })} options={[{ value: '', label: 'Any status' }, ...Object.entries(PRODUCT_STATUS).map(([value, s]) => ({ value, label: s.label }))]} />
        <SelectFilter label="Size" value={f.size} onChange={(v) => set({ size: v })} options={sizeOptions} />
        <SelectFilter label="Colour" value={f.colour} onChange={(v) => set({ colour: v })} options={colourOptions} />
        <FormField label="Available between" className="w-full sm:w-auto">
          <div className="flex items-center gap-1">
            <Button variant="outline" leftIcon={<CalendarRange className="size-4" />} onClick={() => setDatesOpen(true)} disabled={!today} aria-haspopup="dialog" className="h-control">
              {f.from && f.to ? `${store.day(f.from)} – ${store.day(f.to)}` : 'Any dates'}
            </Button>
            {f.from && <IconButton label="Clear dates" icon={<X />} size="sm" onClick={() => set({ from: '', to: '' })} />}
          </div>
        </FormField>
      </FilterBar>

      {f.from && f.to && (
        <p className="mb-3 text-sm text-fg-secondary">
          Showing rentable products free from <span className="font-medium text-fg">{store.day(f.from, { day: 'numeric', month: 'long' })}</span> to{' '}
          <span className="font-medium text-fg">{store.day(f.to, { day: 'numeric', month: 'long' })}</span>, plus each one’s cleaning buffer after the return.
        </p>
      )}

      <div className={cn('mb-3 flex min-h-11 flex-wrap items-center gap-2 rounded-md px-3 py-1.5', selected.size > 0 ? 'bg-surface-sunken' : 'sr-only')} aria-live="polite">
        {selected.size > 0 && (
          <>
            <span className="mr-2 text-sm font-medium text-fg tabular">{selected.size} selected</span>
            <Button size="sm" variant="ghost" leftIcon={<CheckCircle2 className="size-4" />} disabled={!online} disabledReason="You’re offline." onClick={() => void activate(chosen).then((r) => r && setSelected(new Map()))}>
              Activate
            </Button>
            <Button size="sm" variant="ghost" leftIcon={<Archive className="size-4" />} disabled={!online} disabledReason="You’re offline." onClick={() => setDialog({ kind: 'deactivate', products: chosen })}>
              Deactivate
            </Button>
            <Button size="sm" variant="ghost" leftIcon={<FolderInput className="size-4" />} disabled={!online || !cats.data} disabledReason="You’re offline." onClick={() => setDialog({ kind: 'category', products: chosen })}>
              Change category
            </Button>
            <ButtonLink href={labelsHref(chosen.map((p) => p.id))} variant="ghost" size="sm" leftIcon={<Printer className="size-4" />}>
              Print labels
            </ButtonLink>
            <Button size="sm" variant="ghost" leftIcon={<X className="size-4" />} onClick={() => setSelected(new Map())} className="ml-auto">
              Clear selection
            </Button>
          </>
        )}
      </div>

      {grid ? (
        <ProductGrid
          rows={rows}
          loading={list.tableState.loading}
          refreshing={list.tableState.refreshing}
          error={list.error ? { message: errorMessage(list.error), onRetry: list.reload } : null}
          empty={empty}
          selected={selected}
          onToggle={toggle}
          selectAll={selectHeader}
          menu={rowMenu}
          catName={catName}
          pager={list.data && list.data.total > 0 ? <Pager label="Products" page={list.page} pageSize={list.pageSize} total={list.data.total} onPageChange={list.setPage} /> : null}
        />
      ) : (
        <DataTable
          caption="Products"
          columns={columns}
          rows={rows}
          getRowId={(p) => p.id}
          {...list.tableState}
          error={list.error ? { message: errorMessage(list.error), onRetry: list.reload } : null}
          pageSize={list.pageSize}
          manual={{ total: list.data?.total ?? 0, page: list.page, onPageChange: list.setPage }}
          empty={empty}
        />
      )}

      {datesOpen && today && (
        <DatesDialog
          today={today}
          locale={store.settings?.locale}
          initial={{ start: f.from || null, end: f.to || null }}
          onClose={() => setDatesOpen(false)}
          onApply={(r) => {
            set({ from: r.start ?? '', to: r.end ?? '' });
            setDatesOpen(false);
          }}
        />
      )}
      <DeactivateDialog products={dialog?.kind === 'deactivate' ? dialog.products : []} open={dialog?.kind === 'deactivate'} onOpenChange={(o) => !o && setDialog(null)} onDone={() => setSelected(new Map())} />
      <CategoryDialog products={dialog?.kind === 'category' ? dialog.products : []} categories={cats.data?.items ?? []} open={dialog?.kind === 'category'} onOpenChange={(o) => !o && setDialog(null)} onDone={() => setSelected(new Map())} />
    </>
  );
}

function ModeBadges({ p }: { p: ProductDTO }) {
  return (
    <span className="flex flex-wrap gap-1">
      {p.rentable && <Badge size="sm" tone="neutral">Rent</Badge>}
      {p.sellable && <Badge size="sm" tone="neutral">Sale</Badge>}
    </span>
  );
}

function Prices({ p, align = 'end' }: { p: ProductDTO; align?: 'start' | 'end' }) {
  return (
    <span className={cn('flex flex-col', align === 'end' ? 'items-end' : 'items-start')}>
      {p.rentalPrice !== undefined && (
        <span>
          <StoreMoney amount={p.rentalPrice} /> <span className="text-xs text-fg-subtle">/ {p.rentalPriceUnit === 'per_day' ? 'day' : 'rental'}</span>
        </span>
      )}
      {p.salePrice !== undefined && (
        <span className={p.rentalPrice !== undefined ? 'text-xs text-fg-secondary' : undefined}>
          <StoreMoney amount={p.salePrice} /> {p.rentalPrice !== undefined && <span className="text-fg-subtle">to buy</span>}
        </span>
      )}
    </span>
  );
}

function ProductGrid({
  rows,
  loading,
  refreshing,
  error,
  empty,
  selected,
  onToggle,
  selectAll,
  menu,
  catName,
  pager,
}: {
  rows: ProductDTO[];
  loading: boolean;
  refreshing: boolean;
  error: { message: string; onRetry: () => void } | null;
  empty: { title: string; description: string; action: React.ReactNode };
  selected: Map<string, ProductRef>;
  onToggle: (p: ProductDTO, on: boolean) => void;
  selectAll: React.ReactNode;
  menu: (p: ProductDTO) => React.ReactNode;
  catName: (id: string) => string;
  pager: React.ReactNode;
}) {
  const gridClass = 'grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5 2xl:grid-cols-6';
  if (loading) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading products" className={gridClass}>
        {Array.from({ length: 10 }, (_, i) => (
          <Card key={i} padding="none" className="overflow-hidden">
            <Skeleton className="aspect-[3/4] w-full rounded-none" />
            <div className="flex flex-col gap-2 p-3">
              <Skeleton shape="text" />
              <Skeleton shape="text" className="w-1/2" />
            </div>
          </Card>
        ))}
      </div>
    );
  }
  if (error) {
    return <EmptyState tone="error" title="Couldn’t load products" description={error.message} action={<Button variant="outline" size="sm" onClick={error.onRetry}>Try again</Button>} />;
  }
  if (rows.length === 0) return <EmptyState icon={<LayoutGrid />} title={empty.title} description={empty.description} action={empty.action} />;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 text-sm text-fg-secondary">{selectAll} Select this page</div>
      <ul aria-label="Products" aria-busy={refreshing || undefined} className={cn(gridClass, refreshing && 'opacity-60')}>
        {rows.map((p, i) => (
          <li key={p.id}>
            <Card padding="none" className={cn('group flex h-full flex-col overflow-hidden', selected.has(p.id) && 'outline outline-2 outline-ink')}>
              <ProductImage src={p.images[0]?.url} alt={p.images[0]?.alt ?? ''} sizes={GRID_SIZES} priority={i < 5} />
              <div className="absolute left-2 top-2 rounded-sm bg-surface px-1.5 shadow-sm">
                <Checkbox compact label={`Select ${p.name}`} checked={selected.has(p.id)} onChange={(e) => onToggle(p, e.target.checked)} />
              </div>
              <div className="absolute right-1.5 top-1.5 rounded-md bg-surface shadow-sm">{menu(p)}</div>
              <div className="flex flex-1 flex-col gap-1 p-3">
                <Link href={`/admin/inventory/${p.id}`} className={cn('rounded-sm text-sm font-medium leading-snug text-fg hover:underline', focusRing)}>
                  {p.name}
                </Link>
                <p className="text-xs text-fg-subtle">
                  <span className="tabular">{p.sku}</span> · {catName(p.category)}
                </p>
                <div className="mt-auto flex items-end justify-between gap-2 pt-2 text-sm">
                  <Prices p={p} align="start" />
                  {p.status !== 'active' ? <ProductStatusBadge status={p.status} /> : <span className="whitespace-nowrap text-xs tabular text-fg-subtle">Stock {p.usableQty}/{p.stockQty}</span>}
                </div>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      {pager}
    </div>
  );
}

function DatesDialog({ today, locale, initial, onClose, onApply }: { today: string; locale?: string; initial: DateRange; onClose: () => void; onApply: (r: DateRange) => void }) {
  const [range, setRange] = useState<DateRange>(initial);
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      size="md"
      title="Available between"
      description="Pick the pickup and return days. Products show if they’re free for those days plus their cleaning buffer."
      footer={
        <>
          <Button variant="ghost" onClick={() => onApply({ start: null, end: null })}>
            Any dates
          </Button>
          <Button variant="dark" onClick={() => onApply(range)} disabled={!range.start || !range.end} disabledReason="Choose a pickup and a return day.">
            Show available products
          </Button>
        </>
      }
    >
      <DateRangePicker label="Dates" value={range} onChange={setRange} today={today} locale={locale} months={1} hideLegend />
    </Modal>
  );
}
