'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, Archive, CheckCircle2, Download, PackageX, Pencil, Printer } from 'lucide-react';
import { Breadcrumbs } from '@/components/admin/Breadcrumbs';
import { DateRange, Facts } from '@/components/admin/DetailParts';
import { BookingDrawer } from '@/components/admin/LazyBookingDrawer';
import { ProductDetailSkeleton } from '@/components/admin/PageSkeletons';
import { AvailabilityTimeline, availabilityKey, timelineRange } from '@/components/inventory/AvailabilityTimeline';
import { LazyBarcodePreview } from '@/components/inventory/LazyBarcodePreview';
import { DeactivateDialog, useActivateProducts } from '@/components/inventory/ProductActions';
import { productKey } from '@/components/inventory/keys';
import { PRODUCT_STATUS, ProductStatusBadge } from '@/components/inventory/product-status';
import { StoreMoney, StoreSettingsError, useStore } from '@/components/settings/StoreProvider';
import { Badge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { ImageGallery } from '@/components/ui/ImageGallery';
import { StatusPill } from '@/components/ui/StatusPill';
import { Skeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { focusRing } from '@/components/ui/styles';
import { useOnline } from '@/hooks/useOnline';
import { usePagedList } from '@/hooks/usePagedList';
import { useQuery } from '@/hooks/useQuery';
import { useStoreToday } from '@/hooks/useStoreToday';
import { dayStates } from '@/lib/availability-timeline';
import { cn } from '@/lib/cn';
import { BOOKING_STATUS_LABEL } from '@/lib/booking-status';
import { eachDay, type IsoDay } from '@/lib/day';
import { formatMoney } from '@/lib/money';
import { api, errorMessage, isApiError, type BookingSummary, type ProductDTO, type StoreSettings } from '@/services';
import type { ProductTab } from './tabs';


/** AD-04: one product's details, availability timeline, booking history and barcode. */
export function ProductDetail({ id, initialTab }: { id: string; initialTab: ProductTab }) {
  const router = useRouter();
  const online = useOnline();
  const store = useStore();
  const today = useStoreToday(store.settings?.timezone);
  const [tab, setTab] = useState<ProductTab>(initialTab);
  const [deactivating, setDeactivating] = useState(false);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [drawerUsed, setDrawerUsed] = useState(false);
  const activate = useActivateProducts();
  const { data, error, reload } = useQuery(productKey(id), () => api.products.get(id));
  const settings = useQuery('settings', () => api.settings.get());
  const cats = useQuery('categories', () => api.categories.list());
  const product = data?.product.id === id ? data.product : undefined;

  // The barcode and the booking drawer are separate chunks: fetch them alongside the data.
  useEffect(() => {
    void LazyBarcodePreview.preload();
    void BookingDrawer.preload();
  }, []);

  const openBooking = (bookingId: string) => {
    setDrawerUsed(true);
    setBookingId(bookingId);
  };

  function go(next: ProductTab) {
    setTab(next);
    router.replace(next === 'overview' ? `/admin/inventory/${id}` : `/admin/inventory/${id}?tab=${next}`, { scroll: false });
  }

  if (!product && isApiError(error, 'NOT_FOUND')) {
    return <EmptyState icon={<PackageX />} title="This product doesn’t exist" description="It may have been removed, or the link is wrong." action={<ButtonLink href="/admin/inventory" variant="outline" size="sm">Back to inventory</ButtonLink>} />;
  }
  if (!product && error) {
    return <EmptyState tone="error" icon={<AlertCircle />} title="Couldn’t load this product" description={errorMessage(error)} action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>} />;
  }
  if (!product) return <ProductDetailSkeleton />;

  const category = cats.data?.items.find((c) => c.id === product.category)?.name;
  const active = product.status === 'active';
  const content: Record<ProductTab, ReactNode> = {
    overview: <Overview product={product} category={category} settings={settings.data} today={today} onOpenBooking={openBooking} onShowAvailability={() => go('availability')} />,
    availability: today ? <AvailabilityTimeline product={product} today={today} onOpenBooking={openBooking} /> : store.error ? <StoreSettingsError what="availability" /> : <Skeleton className="h-64 w-full" />,
    history: <History productId={product.id} onOpenBooking={openBooking} />,
    barcode: <BarcodeTab product={product} />,
  };

  return (
    <>
      <Breadcrumbs items={[{ label: 'Inventory', href: '/admin/inventory' }, { label: product.name }]} />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="font-display text-display-md font-medium text-fg">{product.name}</h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-secondary">
            <ProductStatusBadge status={product.status} size="md" />
            <span>
              SKU <span className="tabular text-fg">{product.sku}</span>
            </span>
            {product.barcode !== product.sku && (
              <span>
                Barcode <span className="tabular text-fg">{product.barcode}</span>
              </span>
            )}
            {category && <span>{category}</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {active ? (
            <Button variant="ghost" leftIcon={<Archive className="size-4" />} onClick={() => setDeactivating(true)} disabled={!online} disabledReason="You’re offline.">
              Deactivate
            </Button>
          ) : (
            <Button variant="ghost" leftIcon={<CheckCircle2 className="size-4" />} onClick={() => void activate([product])} disabled={!online} disabledReason="You’re offline.">
              Activate
            </Button>
          )}
          <ButtonLink href={`/admin/inventory/labels?ids=${product.id}`} variant="outline" leftIcon={<Printer className="size-4" />}>
            Print label
          </ButtonLink>
          <ButtonLink href={`/admin/inventory/${product.id}/edit`} variant="dark" leftIcon={<Pencil className="size-4" />}>
            Edit
          </ButtonLink>
        </div>
      </div>

      {!active && (
        <p className="mb-4 text-sm text-fg-secondary">
          {PRODUCT_STATUS[product.status].description}
        </p>
      )}

      <Tabs<ProductTab>
        label="Product sections"
        value={tab}
        onValueChange={go}
        items={[
          { value: 'overview', label: 'Overview', content: content.overview },
          { value: 'availability', label: 'Availability', content: content.availability },
          { value: 'history', label: 'History', content: content.history },
          { value: 'barcode', label: 'Barcode', content: content.barcode },
        ]}
      />

      <DeactivateDialog products={[product]} open={deactivating} onOpenChange={setDeactivating} />
      {drawerUsed && <BookingDrawer bookingId={bookingId} onClose={() => setBookingId(null)} today={today ?? undefined} />}
    </>
  );
}

/* ---------- Overview ---------- */

function Overview({
  product: p,
  category,
  settings,
  today,
  onOpenBooking,
  onShowAvailability,
}: {
  product: ProductDTO;
  category?: string;
  settings?: StoreSettings;
  today: IsoDay | null;
  onOpenBooking: (id: string) => void;
  onShowAvailability: () => void;
}) {
  const fmt = settings ? { currency: settings.currency, minorDigits: settings.currencyMinorDigits, locale: settings.locale } : null;
  const unit = p.rentalPriceUnit === 'per_day' ? 'per day' : 'per rental';
  const buffer = p.bufferDays ?? settings?.rental.defaultBufferDays;
  const depositText = () => {
    if (p.depositAmount !== undefined) return <StoreMoney amount={p.depositAmount} />;
    if (!settings || !fmt) return '…';
    const r = settings.rental.depositRule;
    if (r.type === 'per_product') return 'None';
    return r.type === 'percent' ? `Store rule: ${r.value / 100}% of the rental price` : `Store rule: ${formatMoney(r.value, fmt)}`;
  };
  const rows: [ReactNode, ReactNode][] = [
    ['Category', category ?? '…'],
    ['Available for', [p.rentable && 'Rent', p.sellable && 'Sale'].filter(Boolean).join(' and ')],
    ...(p.rentable ? ([['Rental price', <span key="r"><StoreMoney amount={p.rentalPrice ?? 0} /> <span className="text-fg-subtle">{unit}</span></span>], ['Security deposit', depositText()], ['Cleaning buffer', buffer === undefined ? '…' : `${buffer} ${buffer === 1 ? 'day' : 'days'}${p.bufferDays === undefined ? ' (store default)' : ''}`]] as [ReactNode, ReactNode][]) : []),
    ...(p.sellable ? ([['Sale price', <StoreMoney key="s" amount={p.salePrice ?? 0} />]] as [ReactNode, ReactNode][]) : []),
    ...(p.costPrice !== undefined ? ([['Cost price', <StoreMoney key="c" amount={p.costPrice} />]] as [ReactNode, ReactNode][]) : []),
    ['Stock', <span key="q" className="tabular">{p.usableQty} usable of {p.stockQty} · {p.tracking === 'unique' ? 'one of a kind' : 'identical units'}</span>],
    ...(p.size ? ([['Size', p.size]] as [ReactNode, ReactNode][]) : []),
    ...(p.colour ? ([['Colour', p.colour]] as [ReactNode, ReactNode][]) : []),
    ['Kiosk', p.showOnKiosk ? 'Shown' : 'Hidden'],
  ];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <ImageGallery images={p.images.map((i) => ({ src: i.url, alt: i.alt }))} label={p.name} sizes="(min-width: 1024px) 22rem, 100vw" priority />
      <div className="flex min-w-0 flex-col gap-6">
        {p.rentable && today && <RightNow product={p} today={today} onOpenBooking={onOpenBooking} onShowAvailability={onShowAvailability} />}
        <Card padding="md">
          <h2 className="mb-2 text-base font-semibold text-fg">Details</h2>
          <Facts rows={rows} />
          {p.description && <p className="mt-4 border-t border-line pt-4 text-sm text-fg-secondary">{p.description}</p>}
        </Card>
      </div>
    </div>
  );
}

/** Today's state and the next booking, from the same request the Availability tab uses. */
function RightNow({ product, today, onOpenBooking, onShowAvailability }: { product: ProductDTO; today: IsoDay; onOpenBooking: (id: string) => void; onShowAvailability: () => void }) {
  const { from, to } = timelineRange(today);
  const { data } = useQuery(availabilityKey(product.id, from, to), () => api.products.availability(product.id, { from, to }));
  const { day } = useStore();
  if (!data) return <Skeleton className="h-24 w-full" />;
  const state = dayStates([today], data.windows, data.usableQty)[today]!;
  const next = data.windows.find((w) => w.blockedUntil >= today);
  const nextFree = eachDay(today, data.to).find((d) => (data.freeByDay[d] ?? 0) > 0);
  const label = { free: 'Free today', partial: `${state.free} of ${data.usableQty} free today`, booked: 'Booked today', cleaning: 'In cleaning today', unavailable: 'Can’t be booked' }[state.state];
  return (
    <Card padding="md" className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-lg font-semibold text-fg">{label}</p>
        <p className="text-sm text-fg-secondary">
          {next ? (
            <>
              {next.blockedFrom <= today ? 'Now with' : 'Next:'}{' '}
              <button type="button" onClick={() => onOpenBooking(next.bookingId)} className={cn('inline-flex min-h-6 items-center rounded-sm font-medium text-fg underline underline-offset-4', focusRing)}>
                {next.customerName}
              </button>
              , <DateRange start={next.startDate} end={next.endDate} /> ({BOOKING_STATUS_LABEL[next.status].toLowerCase()})
            </>
          ) : (
            'No bookings in the next 6 months.'
          )}
          {state.state !== 'free' && state.state !== 'unavailable' && nextFree && <> · free again {day(nextFree, { weekday: 'short', day: 'numeric', month: 'short' })}</>}
        </p>
      </div>
      <Button variant="outline" size="sm" onClick={onShowAvailability}>
        See availability
      </Button>
    </Card>
  );
}

/* ---------- History ---------- */

function History({ productId, onOpenBooking }: { productId: string; onOpenBooking: (id: string) => void }) {
  const current = usePagedList('bookings', { productId, period: 'current' as const }, (args) => api.bookings.list(args), 10);
  const past = usePagedList('bookings', { productId, period: 'past' as const }, (args) => api.bookings.list(args), 10);
  const columns: DataTableColumn<BookingSummary>[] = [
    { id: 'booking', header: 'Booking', cell: (b) => <span className="tabular font-medium">{b.bookingNumber}</span> },
    { id: 'customer', header: 'Customer', cell: (b) => b.customerName },
    { id: 'dates', header: 'Dates', cell: (b) => <DateRange start={b.startDate} end={b.endDate} /> },
    {
      id: 'status',
      header: 'Status',
      cell: (b) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <StatusPill status={b.status} size="sm" />
          {b.overdueDays && (
            <Badge size="sm" tone="danger" icon={<AlertCircle />}>
              {b.overdueDays}d overdue
            </Badge>
          )}
        </span>
      ),
    },
    { id: 'balance', header: 'Balance due', align: 'right', cell: (b) => <StoreMoney amount={b.balanceDue} /> },
  ];
  const table = (title: string, list: typeof current, empty: { title: string; description: string }) => (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold text-fg">
        {title}
        {list.data && <span className="ml-2 text-sm font-normal text-fg-subtle tabular">{list.data.total}</span>}
      </h2>
      <DataTable
        caption={title}
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(b) => b.id}
        {...list.tableState}
        error={list.error ? { message: errorMessage(list.error), onRetry: list.reload } : null}
        pageSize={list.pageSize}
        manual={{ total: list.data?.total ?? 0, page: list.page, onPageChange: list.setPage }}
        onRowClick={(b) => onOpenBooking(b.id)}
        rowLabel={(b) => `Open booking ${b.bookingNumber} for ${b.customerName}`}
        empty={empty}
      />
    </section>
  );
  return (
    <div className="flex flex-col gap-8">
      {table('Current and upcoming', current, { title: 'Nothing booked', description: 'Reserved, picked-up and in-cleaning bookings for this item show here.' })}
      {table('Past', past, { title: 'No past bookings', description: 'Completed and cancelled bookings show here.' })}
    </div>
  );
}

/* ---------- Barcode ---------- */

function BarcodeTab({ product }: { product: ProductDTO }) {
  const box = useRef<HTMLDivElement>(null);
  function download() {
    const svg = box.current?.querySelector('svg');
    if (!svg) return;
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: `${product.barcode}.svg` });
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
      <Card padding="lg" className="flex flex-col items-center gap-4">
        <div ref={box} className="w-full max-w-sm">
          <LazyBarcodePreview value={product.barcode} height={90} fontSize={18} label={`Barcode ${product.barcode} for ${product.name}`} />
        </div>
      </Card>
      <div className="flex flex-col gap-4">
        <Facts
          rows={[
            ['Code', <span key="c" className="tabular">{product.barcode}</span>],
            ['Format', 'CODE128'],
            ['Source', product.barcode === product.sku ? 'Same as the SKU' : 'An existing tag'],
          ]}
        />
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`/admin/inventory/labels?ids=${product.id}`} variant="dark" leftIcon={<Printer className="size-4" />}>
            Print labels
          </ButtonLink>
          <Button variant="outline" leftIcon={<Download className="size-4" />} onClick={download}>
            Download SVG
          </Button>
        </div>
        <p className="text-sm text-fg-subtle">Change the barcode from Edit. Tags already printed with the old code stop scanning.</p>
      </div>
    </div>
  );
}
