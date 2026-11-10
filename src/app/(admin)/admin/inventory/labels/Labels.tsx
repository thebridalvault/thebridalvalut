'use client';

import { useEffect, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Printer, Tags, Trash2 } from 'lucide-react';
import { Breadcrumbs } from '@/components/admin/Breadcrumbs';
import { PageHeader } from '@/components/admin/PageHeader';
import { BarcodePreview } from '@/components/inventory/BarcodePreview';
import { ProductStatusBadge } from '@/components/inventory/product-status';
import { useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { Combobox } from '@/components/ui/Combobox';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { RadioGroup } from '@/components/ui/RadioGroup';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { Stepper } from '@/components/ui/Stepper';
import { focusRing } from '@/components/ui/styles';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useQuery } from '@/hooks/useQuery';
import { cn } from '@/lib/cn';
import { LABEL_LAYOUTS, paginateLabels, perPage, type LabelLayout } from '@/lib/labels';
import { api, errorMessage, type ProductDTO } from '@/services';

const MAX_COPIES = 100;
const MAX_LABELS = 1000;
const noSubscribe = () => () => {};

/** Every product for the ids, a page of 100 at a time. */
async function fetchByIds(ids: string[]): Promise<ProductDTO[]> {
  const out: ProductDTO[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const page = await api.products.list({ ids: chunk.join(','), pageSize: 100 });
    out.push(...page.items);
  }
  return out;
}

/** AD-05: choose products and copies, pick the label stock, preview the sheets and print. */
export function Labels({ initialIds }: { initialIds: string[] }) {
  const store = useStore();
  const [layoutId, setLayoutId] = useState<LabelLayout['id']>('a4-24');
  const layout = LABEL_LAYOUTS.find((l) => l.id === layoutId)!;
  const [skip, setSkip] = useState(0);
  const [showPrice, setShowPrice] = useState(true);
  const [zoom, setZoom] = useState<'50' | '75' | '100'>('75');
  const [added, setAdded] = useState<ProductDTO[]>([]);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [copies, setCopies] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 200);
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);

  const initial = useQuery(initialIds.length ? `label-products:${initialIds.join(',')}` : null, () => fetchByIds(initialIds));
  const found = useQuery(q ? `label-search:${q}` : null, () => api.products.list({ q, pageSize: 8 }));

  const items = [...(initial.data ?? []), ...added].filter((p, i, all) => !removed.has(p.id) && all.findIndex((x) => x.id === p.id) === i);
  const missing = initial.data ? initialIds.length - initial.data.length : 0;
  const count = (id: string) => copies[id] ?? 1;
  const labels = items.flatMap((p) => Array.from({ length: count(p.id) }, () => p)).slice(0, MAX_LABELS);
  const total = items.reduce((n, p) => n + count(p.id), 0);
  const pages = labels.length ? paginateLabels(labels, layout, layout.cols * layout.rows > 1 ? skip : 0) : [];

  // Keep the chosen products in the URL, so a reload or a shared link prints the same set.
  const idList = items.map((p) => p.id).join(',');
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (idList) sp.set('ids', idList);
    else sp.delete('ids');
    const next = sp.toString().replaceAll('%2C', ',');
    if (next !== window.location.search.slice(1)) window.history.replaceState(null, '', next ? `?${next}` : window.location.pathname);
  }, [idList]);

  function add(id: string | null) {
    const p = found.data?.items.find((x) => x.id === id);
    if (!p) return;
    setRemoved((r) => {
      const next = new Set(r);
      next.delete(p.id);
      return next;
    });
    if (!items.some((x) => x.id === p.id)) setAdded((a) => [...a, p]);
    setSearch('');
  }

  const price = (p: ProductDTO) =>
    [p.rentalPrice !== undefined && `Rent ${store.money(p.rentalPrice)}${p.rentalPriceUnit === 'per_day' ? '/day' : ''}`, p.salePrice !== undefined && `Buy ${store.money(p.salePrice)}`].filter(Boolean).join(' · ');

  return (
    <>
      <Breadcrumbs items={[{ label: 'Inventory', href: '/admin/inventory' }, { label: 'Print labels' }]} />
      <PageHeader
        title="Print labels"
        description="Each label has the name, SKU, price and barcode. Print at 100% scale (“Actual size”) with no margins."
        actions={
          <Button leftIcon={<Printer className="size-4" />} onClick={() => window.print()} disabled={labels.length === 0} disabledReason="Add at least one product to print.">
            Print {labels.length > 0 ? `${labels.length} ${labels.length === 1 ? 'label' : 'labels'}` : ''}
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <Card padding="md" className="flex flex-col gap-4">
            <RadioGroup
              legend="Label stock"
              name="label-layout"
              value={layoutId}
              onValueChange={(v) => {
                setLayoutId(v);
                setSkip(0);
              }}
              options={LABEL_LAYOUTS.map((l) => ({ value: l.id, label: l.name, description: l.detail }))}
            />
            {perPage(layout) > 1 && (
              <Stepper
                label="Skip labels already used on the first sheet"
                value={skip}
                onValueChange={setSkip}
                min={0}
                max={perPage(layout) - 1}
                className="max-w-xs"
              />
            )}
            <Checkbox label="Show the price" description="Leave off for items whose price changes often." checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />
          </Card>

          <Card padding="md" className="flex flex-col gap-3">
            <h2 className="text-base font-semibold text-fg">Products</h2>
            <FormField label="Add a product" hint="Search by name, SKU or barcode.">
              <Combobox
                value={null}
                onValueChange={add}
                onInputChange={setSearch}
                loading={found.loading}
                placeholder="e.g. jhumkas or JWL-012"
                emptyText={q ? 'No products match' : 'Type to search'}
                options={(found.data?.items ?? []).map((p) => ({ value: p.id, label: p.name, description: `${p.sku}${items.some((x) => x.id === p.id) ? ' · already added' : ''}` }))}
              />
            </FormField>
            {initial.pending && initialIds.length > 0 && (
              <div role="status" aria-busy="true" aria-label="Loading products" className="flex flex-col gap-2">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            )}
            {initial.error && !initial.data ? (
              <Alert tone="error" title="Couldn’t load the chosen products" action={<Button size="sm" variant="outline" onClick={initial.reload}>Try again</Button>}>
                {errorMessage(initial.error)}
              </Alert>
            ) : null}
            {missing > 0 && <Alert tone="warning">{missing === 1 ? 'One product' : `${missing} products`} from the link no longer exist and were left out.</Alert>}
            {items.length > 0 && (
              <ul className="flex flex-col divide-y divide-line">
                {items.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2">
                    <div className="flex min-w-0 flex-1 basis-40 flex-col">
                      <span className="truncate text-sm font-medium text-fg">{p.name}</span>
                      <span className="flex items-center gap-2 text-xs text-fg-subtle">
                        <span className="tabular">{p.sku}</span>
                        {p.status !== 'active' && <ProductStatusBadge status={p.status} />}
                      </span>
                    </div>
                    <Stepper label={`Copies of ${p.name}`} hideLabel value={count(p.id)} onValueChange={(n) => setCopies((c) => ({ ...c, [p.id]: n }))} min={1} max={MAX_COPIES} />
                    <IconButton label={`Remove ${p.name}`} icon={<Trash2 />} size="sm" onClick={() => setRemoved((r) => new Set(r).add(p.id))} />
                  </li>
                ))}
              </ul>
            )}
            {items.length > 0 && (
              <p className="text-sm text-fg-secondary tabular" aria-live="polite">
                {total} {total === 1 ? 'label' : 'labels'}
                {perPage(layout) > 1 && ` on ${pages.length} ${pages.length === 1 ? 'sheet' : 'sheets'}`}
                {total > MAX_LABELS && ` · only the first ${MAX_LABELS} print at once`}
              </p>
            )}
          </Card>
        </div>

        <section aria-labelledby="preview-title" className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="preview-title" className="text-base font-semibold text-fg">
              Preview
            </h2>
            <SegmentedControl label="Preview zoom" value={zoom} onValueChange={setZoom} options={[{ value: '50', label: '50%' }, { value: '75', label: '75%' }, { value: '100', label: 'Actual size' }]} />
          </div>
          {items.length === 0 && !initial.pending ? (
            <Card padding="none">
              <EmptyState
                icon={<Tags />}
                title="Choose products to print"
                description="Add them here, or select them in Inventory and choose Print labels."
                action={<ButtonLink href="/admin/inventory" variant="outline" size="sm">Go to inventory</ButtonLink>}
              />
            </Card>
          ) : (
            <div tabIndex={0} role="region" aria-label="Label preview, scrollable" className={cn('overflow-auto rounded-md bg-surface-sunken p-4', focusRing)} style={{ maxHeight: '75vh' }}>
              <div className="flex flex-col items-center gap-4" style={{ zoom: Number(zoom) / 100 } as CSSProperties}>
                {pages.map((page, i) => (
                  <Sheet key={i} page={page} layout={layout} preview showPrice={showPrice} price={price} label={`Sheet ${i + 1} of ${pages.length}`} />
                ))}
              </div>
            </div>
          )}
          {labels.length > 0 && (
            <p className="flex items-start gap-1.5 text-sm text-fg-subtle">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              In the print dialog choose {layout.page.w} × {layout.page.h} mm paper, scale 100% and no margins. Dashed outlines are for the preview only.
            </p>
          )}
        </section>
      </div>

      {hydrated &&
        labels.length > 0 &&
        createPortal(
          <div className="print-root" aria-hidden="true">
            <style>{`@page { size: ${layout.page.w}mm ${layout.page.h}mm; margin: 0; }`}</style>
            {pages.map((page, i) => (
              <Sheet key={i} page={page} layout={layout} showPrice={showPrice} price={price} />
            ))}
          </div>,
          document.body
        )}
    </>
  );
}

function Sheet({ page, layout, preview, showPrice, price, label }: { page: (ProductDTO | null)[]; layout: LabelLayout; preview?: boolean; showPrice: boolean; price: (p: ProductDTO) => string; label?: string }) {
  const mm = (n: number) => `${n}mm`;
  return (
    <div
      role={preview ? 'img' : undefined}
      aria-label={preview ? `${label}: ${page.filter(Boolean).length} labels` : undefined}
      className={cn('print-sheet shrink-0 bg-surface', preview && 'shadow-md')}
      style={{
        width: mm(layout.page.w),
        height: mm(layout.page.h),
        paddingTop: mm(layout.margin.top),
        paddingLeft: mm(layout.margin.left),
        display: 'grid',
        gridTemplateColumns: `repeat(${layout.cols}, ${mm(layout.label.w)})`,
        gridAutoRows: mm(layout.label.h),
      }}
    >
      {page.map((p, i) => (
        <div key={i} className={cn('flex min-h-0 flex-col overflow-hidden text-fg', preview && 'outline-dashed outline-1 -outline-offset-1 outline-line')} style={{ padding: mm(layout.padding) }}>
          {p && <LabelContent product={p} layout={layout} showPrice={showPrice} price={price} />}
        </div>
      ))}
    </div>
  );
}

function LabelContent({ product: p, layout, showPrice, price }: { product: ProductDTO; layout: LabelLayout; showPrice: boolean; price: (p: ProductDTO) => string }) {
  const small = layout.label.h < 30;
  return (
    <>
      <p className={cn('truncate font-semibold leading-tight', small ? 'text-[6.5pt]' : 'text-[8pt]')}>{p.name}</p>
      <p className={cn('truncate leading-tight tabular', small ? 'text-[5.5pt]' : 'text-[7pt]')}>
        {p.sku}
        {showPrice && price(p) && <> · {price(p)}</>}
      </p>
      <BarcodePreview value={p.barcode} height={small ? 34 : 48} fontSize={small ? 12 : 14} fit="box" label={`Barcode ${p.barcode}`} className="mt-[1mm] min-h-0 flex-1" />
    </>
  );
}
