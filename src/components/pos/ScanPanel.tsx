'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Gift, PackageSearch, SearchX, WifiOff, X } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button, ButtonLink } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { ProductImage } from '@/components/ui/ProductImage';
import { Skeleton } from '@/components/ui/Skeleton';
import { focusRing } from '@/components/ui/styles';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { cn } from '@/lib/cn';
import { playScanSound } from '@/lib/scan-sound';
import { api, errorMessage, isApiError, type ProductDTO } from '@/services';
import { toCartProduct, usePosCart, usePosScanner } from '@/stores/usePosCart';
import { useKioskQueueCount } from './KioskQueue';
import { usePos } from './PosContext';
import { ScanField, type ScanFieldStatus } from './ScanField';

/** QR payload the kiosk shows for a wishlist (Phase 8, D-134). Scanning it opens the loader. */
export const WISHLIST_QR_PREFIX = 'TBV-WL:';

/*
 * Products this terminal has already looked up, by barcode. Offline, a scan of one of them
 * still adds it (screen-inventory P-01 O: cached lookups only). Lives for the tab.
 */
const lookedUp = new Map<string, ProductDTO>();
const remember = (p: ProductDTO) => lookedUp.set(p.barcode.toUpperCase(), p);

const STATUS_TEXT: Record<string, string> = { archived: 'inactive', out_of_service: 'out of service', lost: 'marked lost' };

export function ScanPanel({ onWishlistCode, onWishlistIntent }: { onWishlistCode: (code?: string) => void; onWishlistIntent?: () => void }) {
  const { money, isAdmin } = usePos();
  const online = useOnline();
  const queued = useKioskQueueCount();
  const [text, setText] = useState('');
  const q = useDebouncedValue(text.trim(), 150);
  const [status, setStatus] = useState<ScanFieldStatus | null>(null);
  const [unknown, setUnknown] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [errorTick, setErrorTick] = useState(0);
  const soundOn = usePosCart((s) => s.soundOn);
  const addProduct = usePosCart((s) => s.addProduct);
  const reportScan = usePosScanner((s) => s.reportScan);
  const takeQueued = usePosScanner((s) => s.takeQueued);
  const field = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLUListElement>(null);

  const search = useQuery(q.length >= 2 ? `pos:search:${q}` : null, () =>
    api.products.list({ q, status: 'active', pageSize: 12 }).then((r) => {
      r.items.forEach(remember);
      return r;
    })
  );
  const items = q.length >= 2 ? (search.data?.items ?? []) : [];

  function feedback(tone: ScanFieldStatus['tone'], message: string, code?: string) {
    setStatus({ tone, message });
    if (soundOn) playScanSound(tone === 'success' ? 'success' : 'error');
    if (code) reportScan(code, tone === 'success' ? 'success' : 'error');
    if (tone === 'error') setErrorTick((n) => n + 1);
  }

  function add(p: ProductDTO, code?: string) {
    remember(p);
    if (p.status !== 'active') return feedback('error', `${p.name} is ${STATUS_TEXT[p.status] ?? p.status}. It can’t be sold or rented.`, code);
    if (p.usableQty < 1) return feedback('error', `${p.name} has no units left in stock.`, code);
    setUnknown(null);
    const r = addProduct(toCartProduct(p));
    const as = r.mode === 'rental' ? 'rental' : 'sale';
    if (r.kind === 'added') feedback('success', `Added ${p.name} as a ${as}.`, code);
    else if (r.kind === 'incremented') feedback('success', `${p.name}: one more added.`, code);
    else feedback('info', `${p.name} is one of a kind and already in the cart.`, code);
  }

  async function lookup(raw: string) {
    const code = raw.trim().toUpperCase();
    if (code.startsWith(WISHLIST_QR_PREFIX)) return onWishlistCode(code.slice(WISHLIST_QR_PREFIX.length));
    const cached = lookedUp.get(code);
    if (!online) {
      if (cached) return add(cached, code);
      return feedback('error', `Offline: ${code} hasn’t been scanned on this terminal before, so it can’t be looked up.`, code);
    }
    setLooking(true);
    try {
      const { product } = await api.products.byBarcode(code);
      add(product, code);
    } catch (e) {
      if (isApiError(e, 'UNKNOWN_BARCODE')) {
        setUnknown(code);
        feedback('error', `Unknown barcode ${code}.`, code);
      } else if (isApiError(e, 'NETWORK') && cached) {
        add(cached, code);
      } else {
        feedback('error', errorMessage(e), code);
      }
    } finally {
      setLooking(false);
    }
  }

  async function submitText(t: string) {
    const needle = t.toUpperCase();
    if (!online) return lookup(t);
    setLooking(true);
    try {
      const found = q === t && search.data ? search.data : await api.products.list({ q: t, status: 'active', pageSize: 12 });
      found.items.forEach(remember);
      const exact = found.items.find((p) => p.barcode === needle || p.sku === needle);
      const pick = exact ?? (found.items.length === 1 ? found.items[0] : undefined);
      if (pick) {
        setText('');
        add(pick);
      } else if (found.items.length > 1) {
        setStatus({ tone: 'info', message: `${found.items.length} matches. Use the arrow keys to pick one.` });
        focusResult(0);
      } else if (/^[A-Z0-9.-]{4,}$/.test(needle)) {
        setText('');
        await lookup(needle);
      } else {
        feedback('error', `Nothing matches “${t}”.`);
      }
    } catch (e) {
      feedback('error', errorMessage(e));
    } finally {
      setLooking(false);
    }
  }

  function focusResult(i: number) {
    const cards = results.current?.querySelectorAll<HTMLButtonElement>('[data-result]');
    if (!cards?.length) return;
    cards[Math.max(0, Math.min(cards.length - 1, i))]!.focus();
  }

  function onResultsKeyDown(e: KeyboardEvent<HTMLUListElement>) {
    const cards = [...(results.current?.querySelectorAll<HTMLButtonElement>('[data-result]') ?? [])];
    const i = cards.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); focusResult(i + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (i <= 0) field.current?.focus(); else focusResult(i - 1); }
    else if (e.key === 'Home') { e.preventDefault(); focusResult(0); }
    else if (e.key === 'End') { e.preventDefault(); focusResult(cards.length - 1); }
  }

  // A scan on the confirmation screen starts the next sale with it (D-137).
  // Taken inside the timer, so a cancelled first run (Strict Mode mounts effects twice) can't lose it.
  useEffect(() => {
    const id = window.setTimeout(() => {
      const code = takeQueued();
      if (code) void lookup(code);
    }, 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  return (
    <section aria-labelledby="scan-heading" className="flex min-h-0 flex-col gap-3">
      <h2 id="scan-heading" className="sr-only">Scan and search</h2>
      <ScanField
        ref={field}
        value={text}
        onValueChange={(v) => {
          setText(v);
          if (!v) setStatus(null);
        }}
        onScan={(code) => void lookup(code)}
        onSubmitText={(t) => void submitText(t)}
        onArrowDown={() => focusResult(0)}
        status={status}
        loading={looking || (search.loading && q.length >= 2)}
        errorTick={errorTick}
      />

      {unknown && (
        <Alert
          tone="error"
          title="Unknown barcode"
          action={
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" variant="outline" lift={false} onClick={() => { setUnknown(null); setStatus(null); field.current?.focus(); }}>
                Search by name instead
              </Button>
              {isAdmin && (
                <ButtonLink size="sm" variant="ghost" href={`/admin/inventory/new?barcode=${encodeURIComponent(unknown)}`}>
                  Create a product with this barcode
                </ButtonLink>
              )}
            </div>
          }
          className="relative pr-12"
        >
          <p>
            Nothing in the catalogue has the code <span className="font-mono text-base font-semibold tracking-wide">{unknown}</span>. Check the tag, or find the item by name.
            {!isAdmin && ' An admin can add it to the catalogue.'}
          </p>
          <IconButton label="Dismiss" icon={<X />} size="sm" variant="ghost" className="absolute right-2 top-2" onClick={() => { setUnknown(null); field.current?.focus(); }} />
        </Alert>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        {q.length < 2 ? (
          <div className="flex flex-col gap-3 rounded-lg border border-dashed border-line-strong p-4 text-sm text-fg-secondary">
            <p className="flex items-start gap-2">
              <PackageSearch className="mt-0.5 size-5 shrink-0 text-fg-subtle" aria-hidden="true" />
              <span>Scan a tag at any time, even with nothing selected. Or type at least 2 letters of a name, SKU or barcode.</span>
            </p>
            {!online && (
              <p className="flex items-start gap-2 font-medium text-warning-text">
                <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                Offline: only items already scanned on this terminal can be added.
              </p>
            )}
            <Button variant="outline" lift={false} leftIcon={<Gift className="size-4" />} onClick={() => onWishlistCode()} onPointerEnter={onWishlistIntent} onFocus={onWishlistIntent} aria-keyshortcuts="F9">
              Kiosk lists
              {/* D-212: the waiting count moved here from the top bar. */}
              <span className={cn('min-w-6 rounded-full px-1.5 text-center text-sm tabular', queued ? 'bg-ink font-semibold text-white' : 'bg-surface-sunken text-fg-secondary')}>{queued ?? '–'}</span>
              <span className="sr-only"> waiting</span>
              <kbd className="ml-1 rounded-sm border border-line-strong px-1 text-xs">F9</kbd>
            </Button>
          </div>
        ) : !online && !search.data ? (
          <EmptyState icon={<WifiOff />} title="Search needs a connection" description="Scanning still works for items this terminal has seen." />
        ) : search.error && !search.data ? (
          <EmptyState tone="error" icon={<SearchX />} title="Search failed" description={errorMessage(search.error)} action={<Button variant="outline" size="sm" onClick={search.reload}>Try again</Button>} />
        ) : search.pending && !search.data ? (
          <ul className="flex flex-col gap-2" aria-busy="true" aria-label="Loading results">
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex gap-3 rounded-lg border border-line p-2">
                <Skeleton className="h-20 w-16 shrink-0" />
                <div className="flex flex-1 flex-col gap-2 py-1">
                  <Skeleton shape="text" className="w-3/4" />
                  <Skeleton shape="text" className="w-1/2" />
                </div>
              </li>
            ))}
          </ul>
        ) : items.length === 0 ? (
          <EmptyState icon={<SearchX />} title={`No active product matches “${q}”`} description="Check the spelling, or scan the tag." />
        ) : (
          <ul ref={results} onKeyDown={onResultsKeyDown} aria-label={`${items.length} results`} className={cn('flex flex-col gap-2 transition-opacity duration-fast', search.stale && 'opacity-60')}>
            {items.map((p) => (
              <li key={p.id}>
                <ResultCard product={p} money={money} onPick={() => add(p)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function ResultCard({ product: p, money, onPick }: { product: ProductDTO; money: (n: number) => string; onPick: () => void }) {
  const out = p.usableQty < 1;
  return (
    <button
      type="button"
      data-result=""
      onClick={out ? undefined : onPick}
      aria-disabled={out || undefined}
      className={cn(
        'flex w-full min-h-24 gap-3 rounded-lg border border-line bg-surface p-2 text-left transition-colors duration-fast',
        out ? 'cursor-not-allowed opacity-70' : 'hover:border-ink active:bg-surface-sunken',
        focusRing
      )}
    >
      <ProductImage src={p.images[0]?.url} alt="" sizes="64px" emptyLabel="" className="h-20 w-[3.75rem] shrink-0 rounded-md" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-0.5">
        <span className="line-clamp-2 font-medium leading-snug text-fg">{p.name}</span>
        <span className="truncate text-xs text-fg-subtle tabular">
          {p.sku}
          {p.size ? ` · ${p.size}` : ''}
          {p.tracking === 'quantity' ? ` · ${p.usableQty} in stock` : ''}
        </span>
        <span className="mt-auto flex flex-wrap gap-x-3 text-sm tabular text-fg-secondary">
          {p.rentable && p.rentalPrice !== undefined && (
            <span>
              Rent <span className="font-semibold text-fg">{money(p.rentalPrice)}</span>
              {p.rentalPriceUnit === 'per_day' ? '/day' : ''}
            </span>
          )}
          {p.sellable && p.salePrice !== undefined && (
            <span>
              Buy <span className="font-semibold text-fg">{money(p.salePrice)}</span>
            </span>
          )}
          {out && <span className="font-medium text-danger-text">None in stock</span>}
        </span>
      </span>
    </button>
  );
}
