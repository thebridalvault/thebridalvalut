'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Controller, useForm, useWatch, type FieldErrors, type FieldPath } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, Save, ScanBarcode } from 'lucide-react';
import { UnsavedChangesGuard } from '@/components/admin/UnsavedChangesGuard';
import { Alert } from '@/components/ui/Alert';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { MoneyInput } from '@/components/ui/DecimalInput';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { RadioGroup } from '@/components/ui/RadioGroup';
import { Select } from '@/components/ui/Select';
import { Stepper } from '@/components/ui/Stepper';
import { Switch } from '@/components/ui/Switch';
import { Textarea } from '@/components/ui/Textarea';
import { useToast } from '@/components/ui/Toast';
import { focusRing } from '@/components/ui/styles';
import { useOnline } from '@/hooks/useOnline';
import { invalidate, setQueryData, useQuery } from '@/hooks/useQuery';
import { cn } from '@/lib/cn';
import { formatMoney } from '@/lib/money';
import { api, errorMessage, isApiError, type ProductDTO, type StoreSettings } from '@/services';
import { BUFFER_DAYS_MAX, CLEARABLE_PRODUCT_FIELDS, PRODUCT_TAGS_MAX, productCreateSchema, type ProductCreateInput, type ProductUpdateInput } from '@/validators/product';
import { ImageUploader, type ImageUploaderProps } from './ImageUploader';
import { productKey } from './keys';
import { LazyBarcodePreview } from './LazyBarcodePreview';
import { PRODUCT_STATUS, ProductStatusBadge } from './product-status';

type Values = ProductCreateInput;

/** D-164: comma-separated tags. Keeps what's typed (a trailing comma, a half-typed tag) and reports the parsed list. */
function TagsInput({ value, onChange, onBlur }: { value: string[]; onChange: (tags: string[]) => void; onBlur: () => void }) {
  const [text, setText] = useState(() => value.join(', '));
  const [seen, setSeen] = useState(value);
  const parse = (t: string) => [...new Map(t.split(',').map((x) => x.trim()).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()];
  // The form changed the value itself (Discard, a reload): show it.
  if (value !== seen) {
    setSeen(value);
    if (parse(text).join('\n') !== value.join('\n')) setText(value.join(', '));
  }
  return (
    <Input
      value={text}
      autoComplete="off"
      onChange={(e) => {
        setText(e.target.value);
        onChange(parse(e.target.value));
      }}
      onBlur={() => {
        setText(parse(text).join(', '));
        onBlur();
      }}
    />
  );
}
type SectionId = 'basics' | 'images' | 'pricing' | 'rental' | 'stock' | 'barcode';

const SECTIONS: { id: SectionId; title: string; fields: FieldPath<Values>[] }[] = [
  { id: 'basics', title: 'Basics', fields: ['name', 'sku', 'category', 'description', 'size', 'colour', 'tags', 'rentable', 'sellable', 'showOnKiosk', 'featured'] },
  { id: 'images', title: 'Images', fields: ['images'] },
  { id: 'pricing', title: 'Pricing and deposit', fields: ['salePrice', 'rentalPrice', 'rentalPriceUnit', 'depositAmount', 'costPrice'] },
  { id: 'rental', title: 'Rental rules', fields: ['bufferDays'] },
  { id: 'stock', title: 'Stock', fields: ['tracking', 'stockQty'] },
  { id: 'barcode', title: 'Barcode', fields: ['barcode'] },
];

/* Every key present, optional ones as undefined: isDirty compares key by key with these defaults. */
const BLANK: Values = {
  name: '', sku: '', category: '', description: '', barcode: '', tracking: 'unique', stockQty: 1, sellable: false, rentable: true,
  salePrice: undefined, rentalPrice: undefined, rentalPriceUnit: 'per_rental', depositAmount: undefined, costPrice: undefined, bufferDays: undefined,
  size: '', colour: '', tags: [], images: [], showOnKiosk: true, featured: false,
};

function fromProduct(p: ProductDTO): Values {
  return {
    name: p.name, sku: p.sku, category: p.category, description: p.description ?? '', barcode: p.barcode, tracking: p.tracking, stockQty: p.stockQty,
    sellable: p.sellable, rentable: p.rentable, salePrice: p.salePrice, rentalPrice: p.rentalPrice, rentalPriceUnit: p.rentalPriceUnit,
    depositAmount: p.depositAmount, costPrice: p.costPrice, bufferDays: p.bufferDays, size: p.size ?? '', colour: p.colour ?? '',
    tags: p.tags ?? [], images: p.images.map((i) => ({ ...i })), showOnKiosk: p.showOnKiosk, featured: p.featured ?? false,
  };
}

/** Drops values that don't apply (rental fields on a sale-only item) and empty text. */
function toPayload(v: Values): Values {
  const text = (s?: string) => (s?.trim() ? s.trim() : undefined);
  return {
    ...v,
    description: text(v.description),
    size: text(v.size),
    colour: text(v.colour),
    salePrice: v.sellable ? v.salePrice : undefined,
    rentalPrice: v.rentable ? v.rentalPrice : undefined,
    depositAmount: v.rentable ? v.depositAmount : undefined,
    bufferDays: v.rentable ? v.bufferDays : undefined,
    featured: v.showOnKiosk && Boolean(v.featured),
  };
}

/** A PATCH sends null to clear an optional field (JSON drops undefined). */
function toPatch(v: Values, version: number): ProductUpdateInput {
  const out: ProductUpdateInput = { ...toPayload(v), version };
  for (const k of CLEARABLE_PRODUCT_FIELDS) if (out[k] === undefined) out[k] = null;
  return out;
}

const fieldOrder = SECTIONS.flatMap((s) => s.fields);

/** Conflict codes that belong to one field: shown on it, and it gets focus. */
const SERVER_ERROR_FIELD: Partial<Record<string, FieldPath<Values>>> = { DUPLICATE_SKU: 'sku', DUPLICATE_BARCODE: 'barcode', STOCK_BELOW_BOOKED: 'stockQty' };

function sectionErrorCount(errors: FieldErrors<Values>, section: (typeof SECTIONS)[number]) {
  return section.fields.filter((f) => errors[f as keyof Values]).length;
}

/**
 * AD-03 / AD-04 edit: one sectioned form for new and existing products. An edit is pinned to
 * the version it opened with, so a background refresh never silently overrides someone else's
 * save (STALE_VERSION); if the product changes meanwhile, a banner says so straight away.
 */
export function ProductForm({ product: latest, initialBarcode }: { product?: ProductDTO; /** New product from an unknown POS scan (E10): the tag's code. */ initialBarcode?: string }) {
  const router = useRouter();
  const [product] = useState(latest);
  const [savedVersion, setSavedVersion] = useState<number | null>(null);
  const { toast } = useToast();
  const online = useOnline();
  const editing = product !== undefined;
  const settings = useQuery('settings', () => api.settings.get());
  const cats = useQuery('categories', () => api.categories.list());
  const facets = useQuery('products-facets', () => api.products.facets());
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [barcodeMode, setBarcodeMode] = useState<'sku' | 'manual'>((product && product.barcode !== product.sku) || (!product && initialBarcode) ? 'manual' : 'sku');
  const [barcodeCheck, setBarcodeCheck] = useState<{ state: 'checking' | 'free' | 'taken'; code: string } | null>(null);
  const formErrorRef = useRef<HTMLDivElement>(null);

  const { register, control, handleSubmit, setValue, setError, clearErrors, reset, getValues, formState } = useForm<Values>({
    resolver: zodResolver(productCreateSchema),
    defaultValues: product ? fromProduct(product) : initialBarcode ? { ...BLANK, barcode: initialBarcode } : BLANK,
  });
  const { errors, isDirty, isSubmitting, isSubmitted } = formState;
  const [rentable, sellable, tracking, sku, barcode, salePrice, rentalPrice, depositAmount, costPrice, bufferDays, showOnKiosk] = useWatch({
    control,
    name: ['rentable', 'sellable', 'tracking', 'sku', 'barcode', 'salePrice', 'rentalPrice', 'depositAmount', 'costPrice', 'bufferDays', 'showOnKiosk'],
  });

  // The barcode chunk starts loading with the form's data.
  useEffect(() => void LazyBarcodePreview.preload(), []);

  useEffect(() => {
    if (formError) formErrorRef.current?.focus();
  }, [formError]);

  const s = settings.data;
  const fmt = s ? { currency: s.currency, minorDigits: s.currencyMinorDigits, locale: s.locale } : null;
  const moneyHint = (minor: number | undefined, extra?: ReactNode) =>
    minor !== undefined && fmt ? (
      <>
        Saved as <span className="tabular">{minor}</span> minor units ({formatMoney(minor, fmt)}).{extra && <> {extra}</>}
      </>
    ) : (
      extra
    );

  function syncBarcodeFromSku(next: string) {
    if (barcodeMode === 'sku') setValue('barcode', next.trim().toUpperCase(), { shouldDirty: true, shouldValidate: isSubmitted });
  }

  /** Scanning an existing tag: warn now if another product already has it (AD-03 C state). */
  async function checkBarcode(raw: string) {
    const code = raw.trim().toUpperCase();
    if (!code || code === product?.barcode) return setBarcodeCheck(null);
    setBarcodeCheck({ state: 'checking', code });
    try {
      const { product: other } = await api.products.byBarcode(code);
      if (other.id === product?.id) return setBarcodeCheck(null);
      setBarcodeCheck({ state: 'taken', code });
      setError('barcode', { type: 'server', message: `Barcode ${code} is already on “${other.name}”.` });
    } catch (e) {
      setBarcodeCheck(isApiError(e, 'UNKNOWN_BARCODE') ? { state: 'free', code } : null);
    }
  }

  function applyServerError(e: unknown) {
    if (isApiError(e, 'STALE_VERSION')) return setStale(true);
    const name = isApiError(e) ? SERVER_ERROR_FIELD[e.code] : undefined;
    if (name && isApiError(e)) return setError(name, { type: 'server', message: e.message }, { shouldFocus: true });
    if (isApiError(e, 'VALIDATION_FAILED')) {
      const issues = (e.details?.issues as { path: (string | number)[]; message: string }[] | undefined) ?? [];
      const mapped = issues.filter((i) => i.path.length > 0);
      if (mapped.length) {
        mapped.sort((a, b) => fieldOrder.indexOf(a.path[0] as FieldPath<Values>) - fieldOrder.indexOf(b.path[0] as FieldPath<Values>));
        mapped.forEach((i, n) => setError(i.path.join('.') as FieldPath<Values>, { type: 'server', message: i.message }, { shouldFocus: n === 0 }));
        return;
      }
    }
    setFormError(errorMessage(e));
  }

  const onSubmit = handleSubmit(
    async (values) => {
      setFormError(null);
      try {
        const { product: saved } = editing ? await api.products.update(product.id, toPatch(values, product.version)) : await api.products.create(toPayload(values));
        setSavedVersion(saved.version);
        reset(fromProduct(saved));
        // The product page opens on the saved values at once; lists refresh in the background.
        void setQueryData(productKey(saved.id), { product: saved });
        void invalidate('products:');
        void invalidate('products-facets');
        void invalidate(`availability:${saved.id}`);
        toast({ tone: 'success', title: editing ? 'Changes saved' : 'Product added', description: saved.name });
        router.push(`/admin/inventory/${saved.id}`);
      } catch (e) {
        applyServerError(e);
      }
    },
    () => setFormError(null)
  );

  const busy = isSubmitting || uploading;
  const categoryOptions = (cats.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }));

  return (
    <form noValidate onSubmit={onSubmit} className="grid grid-cols-1 gap-6 xl:grid-cols-[12rem_minmax(0,1fr)]">
      <UnsavedChangesGuard when={isDirty && !isSubmitting} what="this product" />

      <nav aria-label="Form sections" className="hidden xl:block">
        <ol className="sticky top-[calc(var(--topbar-h)+1.5rem)] flex flex-col gap-1">
          {SECTIONS.map((sec) => {
            const n = sectionErrorCount(errors, sec);
            return (
              <li key={sec.id}>
                <a href={`#${sec.id}`} className={cn('flex min-h-9 items-center justify-between gap-2 rounded-sm px-2 text-sm text-fg-secondary hover:bg-surface-hover hover:text-fg', focusRing)}>
                  {sec.title}
                  {n > 0 && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-danger-text">
                      <AlertCircle className="size-3.5" aria-hidden="true" />
                      {n}
                      <span className="sr-only">{n === 1 ? 'error' : 'errors'}</span>
                    </span>
                  )}
                </a>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="flex min-w-0 flex-col gap-6">
        {(stale || (latest && product && latest.version !== product.version && latest.version !== savedVersion)) && (
          <Alert
            tone="warning"
            title="Someone else changed this product"
            action={
              <Button type="button" variant="outline" size="sm" leftIcon={<RefreshCw className="size-4" />} onClick={() => window.location.reload()}>
                Load the latest version
              </Button>
            }
          >
            {stale ? 'Another admin saved it while you were editing, so your changes weren’t saved.' : 'Another admin saved it after you opened this form, so saving here would fail.'} Loading the latest version discards your edits; note anything you need first.
          </Alert>
        )}
        {Boolean((cats.error && !cats.data) || (settings.error && !settings.data)) && (
          <Alert
            tone="error"
            title={cats.error && !cats.data ? 'Categories didn’t load' : 'Store settings didn’t load'}
            action={
              <Button type="button" variant="outline" size="sm" leftIcon={<RefreshCw className="size-4" />} onClick={() => { if (cats.error) cats.reload(); if (settings.error) settings.reload(); }}>
                Try again
              </Button>
            }
          >
            {errorMessage(cats.error ?? settings.error)} The form needs them for the category list, currency and default buffer.
          </Alert>
        )}
        {formError && (
          <Alert ref={formErrorRef} tone="error" title="Not saved">
            {formError}
          </Alert>
        )}
        {Object.keys(errors).length > 0 && isSubmitted && !formError && (
          <p className="flex items-center gap-1.5 text-sm font-medium text-danger-text" role="alert">
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            Check the {Object.keys(errors).length === 1 ? 'highlighted field' : `${Object.keys(errors).length} highlighted fields`} and save again.
          </p>
        )}

        <Section id="basics" title="Basics">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField label="Name" error={errors.name?.message} required className="md:col-span-2">
              <Input {...register('name')} autoComplete="off" placeholder="e.g. Ruby Zardozi Bridal Lehenga" />
            </FormField>
            <FormField label="SKU" error={errors.sku?.message} required hint="Letters, digits and dashes. Saved in capitals.">
              <Input {...register('sku', { onChange: (e) => syncBarcodeFromSku(e.target.value) })} autoComplete="off" spellCheck={false} className="uppercase tabular" placeholder="e.g. LEH-RUBY-M" />
            </FormField>
            <FormField
              label="Category"
              error={errors.category?.message}
              required
              hint={cats.data && cats.data.items.length === 0 ? <>No categories yet. <Link href="/admin/settings?tab=categories" className="underline underline-offset-4">Add one in Settings</Link>.</> : undefined}
            >
              <Select {...register('category')} aria-busy={(!cats.data && !cats.error) || undefined} placeholder={cats.data ? 'Choose a category' : cats.error ? 'Categories didn’t load' : 'Loading categories…'} options={categoryOptions} />
            </FormField>
            <FormField label="Size" error={errors.size?.message} hint="Optional. e.g. S, M, UK 4–7">
              <Input {...register('size')} list="tbv-sizes" autoComplete="off" />
            </FormField>
            <FormField label="Colour" error={errors.colour?.message} hint="Optional. Used by the colour filter.">
              <Input {...register('colour')} list="tbv-colours" autoComplete="off" />
            </FormField>
            <Controller
              control={control}
              name="tags"
              render={({ field, fieldState }) => (
                <FormField
                  label="Style tags"
                  error={fieldState.error?.message ?? (Array.isArray(errors.tags) ? errors.tags.find(Boolean)?.message : undefined)}
                  hint={`Optional. Silhouette or style, separated by commas, e.g. A-line, Lightweight. Up to ${PRODUCT_TAGS_MAX}. The kiosk’s style filter uses them.`}
                  className="md:col-span-2"
                >
                  <TagsInput value={field.value ?? []} onChange={field.onChange} onBlur={field.onBlur} />
                </FormField>
              )}
            />
            <datalist id="tbv-sizes">{facets.data?.sizes.map((v) => <option key={v} value={v} />)}</datalist>
            <datalist id="tbv-colours">{facets.data?.colours.map((v) => <option key={v} value={v} />)}</datalist>
            <FormField label="Description" error={errors.description?.message} hint="Shown on the kiosk and to staff. Optional." className="md:col-span-2">
              <Textarea {...register('description')} rows={3} />
            </FormField>
          </div>
          <fieldset className="flex flex-col gap-1">
            <legend className="text-sm font-medium text-fg">
              Available for<span className="ml-0.5 text-primary-text" aria-hidden="true">*</span>
              <span className="sr-only"> (required)</span>
            </legend>
            <div className="flex flex-wrap gap-x-8">
              <Checkbox label="Rent" description="Booked for dates, then returned" {...register('rentable', { onChange: () => isSubmitted && clearErrors('rentable') })} invalid={Boolean(errors.rentable)} />
              <Checkbox label="Sale" description="Sold outright" {...register('sellable', { onChange: () => isSubmitted && clearErrors('rentable') })} invalid={Boolean(errors.rentable)} />
            </div>
            {errors.rentable?.message && <FieldError message={errors.rentable.message} />}
          </fieldset>
          <Controller
            control={control}
            name="showOnKiosk"
            render={({ field }) => <Switch label="Show on the kiosk" description="Customers can browse it and add it to a wishlist." checked={field.value} onCheckedChange={field.onChange} onText="Shown" offText="Hidden" />}
          />
          <Controller
            control={control}
            name="featured"
            render={({ field }) => (
              <Switch
                label="Feature on the kiosk welcome screen"
                description={showOnKiosk ? 'Its first photo joins the slideshow customers see before they start. Up to six featured pieces are shown.' : 'Turn on “Show on the kiosk” first.'}
                checked={Boolean(field.value) && showOnKiosk}
                disabled={!showOnKiosk}
                onCheckedChange={field.onChange}
                onText="Featured"
                offText="Not featured"
              />
            )}
          />
        </Section>

        <Section id="images" title="Images" description="The first photo is the primary one: it’s shown in lists, on the kiosk and on labels.">
          <Controller
            control={control}
            name="images"
            render={({ field }) => (
              <ImageUploader
                value={field.value}
                onChange={field.onChange}
                errors={errors.images as ImageUploaderProps['errors']}
                onBusyChange={setUploading}
                disabled={!online}
                disabledReason="You’re offline. Photos can be added when the connection is back."
              />
            )}
          />
          {errors.images?.message && <FieldError message={errors.images.message} />}
        </Section>

        <Section id="pricing" title="Pricing and deposit" description={s ? `Prices are in ${s.currency}. Type them as you would on a price tag; they’re saved as whole minor units.` : undefined}>
          {!fmt ? (
            <p className="text-sm text-fg-subtle" role="status">
              <Loader2 className="mr-1.5 inline size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Loading store currency…
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {rentable && (
                <>
                  <Controller
                    control={control}
                    name="rentalPrice"
                    render={({ field }) => (
                      <FormField label="Rental price" error={errors.rentalPrice?.message} required hint={moneyHint(rentalPrice)}>
                        <MoneyInput ref={field.ref} value={field.value} onValueChange={(v) => field.onChange(v ?? undefined)} onBlur={field.onBlur} currency={fmt.currency} minorDigits={fmt.minorDigits} locale={fmt.locale} />
                      </FormField>
                    )}
                  />
                  <Controller
                    control={control}
                    name="rentalPriceUnit"
                    render={({ field }) => (
                      <RadioGroup
                        legend="Rental price is"
                        name="rental-unit"
                        orientation="horizontal"
                        value={field.value}
                        onValueChange={field.onChange}
                        options={[
                          { value: 'per_rental', label: 'Per rental' },
                          { value: 'per_day', label: 'Per day' },
                        ]}
                      />
                    )}
                  />
                  <Controller
                    control={control}
                    name="depositAmount"
                    render={({ field }) => (
                      <FormField label="Security deposit" error={errors.depositAmount?.message} hint={moneyHint(depositAmount, depositAmount === undefined && s ? depositRuleText(s) : undefined)}>
                        <MoneyInput ref={field.ref} value={field.value} onValueChange={(v) => field.onChange(v ?? undefined)} onBlur={field.onBlur} currency={fmt.currency} minorDigits={fmt.minorDigits} locale={fmt.locale} placeholder="Store rule" />
                      </FormField>
                    )}
                  />
                </>
              )}
              {sellable && (
                <Controller
                  control={control}
                  name="salePrice"
                  render={({ field }) => (
                    <FormField label="Sale price" error={errors.salePrice?.message} required hint={moneyHint(salePrice)}>
                      <MoneyInput ref={field.ref} value={field.value} onValueChange={(v) => field.onChange(v ?? undefined)} onBlur={field.onBlur} currency={fmt.currency} minorDigits={fmt.minorDigits} locale={fmt.locale} />
                    </FormField>
                  )}
                />
              )}
              <Controller
                control={control}
                name="costPrice"
                render={({ field }) => (
                  <FormField label="Cost price" error={errors.costPrice?.message} hint={moneyHint(costPrice, 'Optional. Only admins see it.')}>
                    <MoneyInput ref={field.ref} value={field.value} onValueChange={(v) => field.onChange(v ?? undefined)} onBlur={field.onBlur} currency={fmt.currency} minorDigits={fmt.minorDigits} locale={fmt.locale} />
                  </FormField>
                )}
              />
              {!rentable && !sellable && <p className="text-sm text-fg-subtle md:col-span-2">Choose Rent or Sale under Basics to set its price.</p>}
            </div>
          )}
        </Section>

        <Section id="rental" title="Rental rules" description="After each rental the item stays blocked for cleaning and checks. Existing bookings keep the buffer they were booked with.">
          {!rentable ? (
            <p className="text-sm text-fg-subtle">Only for items available to rent.</p>
          ) : (
            <Controller
              control={control}
              name="bufferDays"
              render={({ field }) => {
                const fallback = s?.rental.defaultBufferDays;
                const days = field.value ?? fallback ?? 0;
                return (
                  <div className="flex flex-col gap-4">
                    <RadioGroup
                      legend="Cleaning buffer"
                      name="buffer-mode"
                      value={field.value === undefined ? 'default' : 'custom'}
                      onValueChange={(mode) => field.onChange(mode === 'default' ? undefined : (fallback ?? 0))}
                      options={[
                        { value: 'default', label: `Store default${fallback !== undefined ? ` (${fallback} ${fallback === 1 ? 'day' : 'days'})` : ''}`, description: 'Follows Settings → Rental rules.' },
                        { value: 'custom', label: 'Set for this product', description: 'e.g. longer for heavy embroidery, 0 for jewellery.' },
                      ]}
                    />
                    {field.value !== undefined && (
                      <Stepper label="Buffer (days)" value={field.value} onValueChange={field.onChange} min={0} max={BUFFER_DAYS_MAX} className="max-w-xs" />
                    )}
                    {errors.bufferDays?.message && <FieldError message={errors.bufferDays.message} />}
                    <p className="text-sm text-fg-secondary" aria-live="polite">
                      A 5-day rental blocks this item for <span className="font-medium text-fg">{5 + days} days</span> (5 rented + {days} cleaning).
                    </p>
                  </div>
                );
              }}
            />
          )}
        </Section>

        <Section id="stock" title="Stock">
          <Controller
            control={control}
            name="tracking"
            render={({ field }) => (
              <RadioGroup
                legend="How it’s tracked"
                name="tracking"
                value={field.value}
                onValueChange={(t) => {
                  field.onChange(t);
                  if (t === 'unique') setValue('stockQty', 1, { shouldDirty: true, shouldValidate: isSubmitted });
                }}
                options={[
                  { value: 'unique', label: 'One of a kind', description: 'A single physical piece with its own tag, like a bridal lehenga.' },
                  { value: 'quantity', label: 'Several identical units', description: 'One barcode for all of them, like jhumkas. Availability counts units.' },
                ]}
              />
            )}
          />
          <Controller
            control={control}
            name="stockQty"
            render={({ field }) => (
              <div className="flex flex-col gap-1">
                <Stepper label="Units in stock" value={field.value} onValueChange={field.onChange} min={1} max={9999} disabled={tracking === 'unique'} className="max-w-xs" />
                {errors.stockQty?.message ? <FieldError message={errors.stockQty.message} /> : tracking === 'unique' && <p className="text-sm text-fg-subtle">Always 1 for a one-of-a-kind item.</p>}
              </div>
            )}
          />
          {product && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-fg-secondary">
              Status: <ProductStatusBadge status={product.status} />
              <span>{PRODUCT_STATUS[product.status].description} Change it from the product page.</span>
            </div>
          )}
        </Section>

        <Section id="barcode" title="Barcode" description="Printed on labels and scanned at the POS (CODE128).">
          <RadioGroup
            legend="Barcode source"
            name="barcode-mode"
            value={barcodeMode}
            onValueChange={(mode) => {
              setBarcodeMode(mode);
              setBarcodeCheck(null);
              if (mode === 'sku') setValue('barcode', getValues('sku').trim().toUpperCase(), { shouldDirty: true, shouldValidate: isSubmitted });
            }}
            options={[
              { value: 'sku', label: 'Same as the SKU', description: 'For new tags printed from here.' },
              { value: 'manual', label: 'An existing tag', description: 'Scan the tag or type its code.' },
            ]}
          />
          <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
            <FormField
              label="Barcode"
              error={errors.barcode?.message}
              required
              hint={barcodeMode === 'sku' ? 'Follows the SKU.' : barcodeCheck?.state === 'free' ? undefined : 'Scanning works: the scanner types the code and presses Enter.'}
            >
              <Input
                {...register('barcode', {
                  onBlur: (e) => barcodeMode === 'manual' && void checkBarcode(e.target.value),
                  onChange: () => setBarcodeCheck(null),
                })}
                readOnly={barcodeMode === 'sku'}
                onKeyDown={(e) => {
                  // A scanner ends with Enter: check the code instead of submitting the form.
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (barcodeMode === 'manual') void checkBarcode(e.currentTarget.value);
                  }
                }}
                leftIcon={<ScanBarcode />}
                autoComplete="off"
                spellCheck={false}
                className={cn('uppercase tabular tracking-wide', barcodeMode === 'sku' && 'bg-surface-muted')}
                rightSlot={barcodeCheck?.state === 'checking' ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : undefined}
              />
            </FormField>
            <div className="flex min-h-28 flex-col justify-center rounded-md border border-line bg-surface p-4">
              <LazyBarcodePreview value={barcode} height={56} fontSize={14} />
            </div>
          </div>
          <p className="min-h-5 text-sm" aria-live="polite">
            {barcodeCheck?.state === 'checking' && <span className="text-fg-subtle">Checking {barcodeCheck.code}…</span>}
            {barcodeCheck?.state === 'free' && (
              <span className="inline-flex items-center gap-1.5 font-medium text-success-text">
                <CheckCircle2 className="size-4" aria-hidden="true" />
                No other product uses {barcodeCheck.code}.
              </span>
            )}
          </p>
          {barcodeMode === 'sku' && sku && sku.trim().length < 4 && <p className="text-sm text-fg-subtle">A barcode needs at least 4 characters, so use a longer SKU or an existing tag.</p>}
        </Section>

        <div className="sticky bottom-0 z-sticky -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-surface px-4 py-3 lg:-mx-8 lg:px-8">
          <p className="mr-auto text-sm text-fg-subtle" aria-live="polite">
            {!online ? 'You’re offline. Changes can’t be saved until the connection is back.' : uploading ? 'Waiting for photos to finish uploading…' : isDirty ? 'You have unsaved changes.' : editing ? 'No changes yet.' : ''}
          </p>
          <ButtonLink href={editing ? `/admin/inventory/${product.id}` : '/admin/inventory'} variant="ghost">
            Cancel
          </ButtonLink>
          <Button
            type="submit"
            leftIcon={<Save className="size-4" />}
            loading={isSubmitting}
            loadingText="Saving"
            disabled={busy || !online || (editing && !isDirty)}
            disabledReason={!online ? 'You’re offline.' : uploading ? 'Wait for photos to finish uploading.' : 'Nothing to save yet.'}
          >
            {editing ? 'Save changes' : 'Add product'}
          </Button>
        </div>
      </div>
    </form>
  );
}

function depositRuleText(s: StoreSettings) {
  const r = s.rental.depositRule;
  if (r.type === 'per_product') return 'Leave empty for no deposit.';
  if (r.type === 'percent') return `Leave empty to use the store rule (${r.value / 100}% of the rental price).`;
  return `Leave empty to use the store rule (${formatMoney(r.value, { currency: s.currency, minorDigits: s.currencyMinorDigits, locale: s.locale })} per item).`;
}

function Section({ id, title, description, children }: { id: SectionId; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <Card padding="md" className="scroll-mt-[calc(var(--topbar-h)+1rem)] p-5 md:p-6" id={id} aria-labelledby={`${id}-title`} role="region">
      <div className="mb-4 flex flex-col gap-1">
        <h2 id={`${id}-title`} className="text-base font-semibold text-fg">
          {title}
        </h2>
        {description && <p className="text-sm text-fg-secondary">{description}</p>}
      </div>
      <div className="flex flex-col gap-4">{children}</div>
    </Card>
  );
}

function FieldError({ message }: { message: string }) {
  return (
    <p className="flex items-start gap-1.5 text-sm font-medium text-danger-text">
      <AlertCircle className="mt-px size-4 shrink-0" aria-hidden="true" />
      <span>
        <span className="sr-only">Error: </span>
        {message}
      </span>
    </p>
  );
}
