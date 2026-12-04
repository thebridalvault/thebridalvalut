'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowUpDown, Loader2, Search, SearchX, SlidersHorizontal, WifiOff, X } from 'lucide-react';
import { lazyComponent } from '@/components/lazy';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/Skeleton';
import { focusRing } from '@/components/ui/styles';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useInfiniteList } from '@/hooks/useInfiniteList';
import { useOnline } from '@/hooks/useOnline';
import { setQueryData, useQuery } from '@/hooks/useQuery';
import { cn } from '@/lib/cn';
import { fadeUp, stagger } from '@/lib/motion';
import { api, errorMessage, type KioskProductDTO } from '@/services';
import { KIOSK_SORTS, type KioskSort } from '@/lib/kiosk-constants';
import { Chip } from './Chip';
import { CATALOGUE_PAGE_SIZE, fetchCatalogue, kioskKeys } from './data';
import { bandLabel, drawerCount, EMPTY_FILTERS, SORT_LABELS, toQuery, type Filters } from './filters';
import { useKiosk } from './KioskSession';
import { ProductCard } from './ProductCard';
import { markRevealed, revealPending } from './reveal';

const ProductDetail = lazyComponent(() => import('./ProductDetail').then((m) => m.ProductDetail));
const FilterDrawer = lazyComponent(() => import('./FilterDrawer').then((m) => m.FilterDrawer));

/** Cards that stagger in on the first load; the rest of page 1 simply appears (keeps the reveal under 0.6 s). */
const STAGGER_CARDS = 8;

export function CatalogueSkeleton() {
  return (
    <ul role="status" aria-busy="true" aria-label="Loading the catalogue" className="grid grid-cols-2 gap-5 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: 8 }, (_, i) => (
        <li key={i} className="flex flex-col gap-3">
          <Skeleton className="aspect-[3/4] w-full rounded-lg" />
          <Skeleton shape="text" lines={2} className="px-1" />
        </li>
      ))}
    </ul>
  );
}

function SortDialog({ open, onOpenChange, value, onChange, showPrices }: { open: boolean; onOpenChange: (o: boolean) => void; value: KioskSort; onChange: (s: KioskSort) => void; showPrices: boolean }) {
  const options = KIOSK_SORTS.filter((s) => showPrices || !s.startsWith('price'));
  return (
    <Modal open={open} onOpenChange={onOpenChange} size="sm" title="Sort by">
      <div role="radiogroup" aria-label="Sort by" className="flex flex-col gap-2 pb-4">
        {options.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={s === value}
            onClick={() => {
              onChange(s);
              onOpenChange(false);
            }}
            className={cn('flex h-14 items-center justify-between rounded-md border px-5 text-lg', s === value ? 'border-ink bg-ink text-white' : 'border-line-strong text-fg', focusRing)}
          >
            {SORT_LABELS[s]}
            {s === value && <span className="text-sm font-medium">Selected</span>}
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** K-03: the catalogue. Filters live in this screen's state: the idle reset clears them with the screen. */
export function Catalogue() {
  const { settings, money } = useKiosk();
  const online = useOnline();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 300);
  const query = toQuery(filters, q);
  const list = useInfiniteList(kioskKeys.catalogue, query, fetchCatalogue, CATALOGUE_PAGE_SIZE);
  const facets = useQuery(kioskKeys.facets, () => api.kiosk.facets());
  const [openProduct, setOpenProduct] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  // The stagger plays when the cards arrive after the grid first renders (from the attract screen). Cards the
  // server already painted (a direct load, QuerySeed) stay as they are, instead of hiding until the script runs.
  const [reveal] = useState(() => revealPending() && list.items.length === 0);
  const sentinel = useRef<HTMLDivElement>(null);
  const showPrices = settings?.showPrices ?? false;

  useEffect(() => {
    if (list.items.length) markRevealed();
  }, [list.items.length]);

  // Load the next page well before the end of the grid, so scrolling never waits.
  const { loadMore } = list;
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && loadMore(), { rootMargin: '1200px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore]);

  const open = useCallback((p: KioskProductDTO) => {
    // The detail renders from this at once (and offline), then refreshes in the background.
    void setQueryData(kioskKeys.product(p.id), { product: p });
    setOpenProduct(p.id);
  }, []);
  const intent = useCallback(() => void ProductDetail.preload(), []);

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const clearAll = () => {
    setFilters((f) => ({ ...EMPTY_FILTERS, sort: f.sort }));
    setSearch('');
  };

  const active = [
    ...filters.colours.map((v) => ({ key: `c-${v}`, label: v, remove: () => set({ colours: filters.colours.filter((x) => x !== v) }) })),
    ...filters.sizes.map((v) => ({ key: `s-${v}`, label: `Size ${v}`, remove: () => set({ sizes: filters.sizes.filter((x) => x !== v) }) })),
    ...filters.tags.map((v) => ({ key: `t-${v}`, label: v, remove: () => set({ tags: filters.tags.filter((x) => x !== v) }) })),
    ...(filters.price ? [{ key: 'price', label: bandLabel(filters.price, money), remove: () => set({ price: undefined }) }] : []),
  ];
  const narrowed = Boolean(q || filters.category || filters.mode || active.length);
  const inDrawer = drawerCount(filters);

  let body;
  if (list.pending) body = <CatalogueSkeleton />;
  else if (!list.items.length && list.error) {
    body = !online ? (
      <EmptyState
        size="comfortable"
        icon={<WifiOff />}
        title="We’re offline for a moment"
        description="These choices haven’t been loaded yet. Pieces you’ve already seen are still here."
        action={narrowed ? <Button variant="outline" size="xl" onClick={clearAll}>Show everything</Button> : undefined}
      />
    ) : (
      <EmptyState size="comfortable" tone="error" icon={<AlertCircle />} title="We couldn’t load the catalogue" description={errorMessage(list.error)} action={<Button variant="outline" size="xl" onClick={list.reload}>Try again</Button>} />
    );
  } else if (!list.items.length) {
    body = (
      <EmptyState
        size="comfortable"
        icon={<SearchX />}
        title={narrowed ? 'Nothing matches those choices' : 'The catalogue is being updated'}
        description={narrowed ? 'Try fewer filters, or ask our team: not everything we have is on the kiosk.' : 'Please ask a member of our team to show you the collection.'}
        action={narrowed ? <Button variant="outline" size="xl" onClick={clearAll}>Clear all filters</Button> : undefined}
      />
    );
  } else {
    body = (
      <>
        <motion.ul
          variants={reveal ? stagger : undefined}
          initial={reveal ? 'hidden' : false}
          animate="show"
          aria-label="Catalogue"
          className={cn('grid grid-cols-2 gap-5 transition-opacity duration-base lg:grid-cols-3 xl:grid-cols-4', list.stale && 'opacity-60')}
        >
          {list.items.map((p, i) => (
            <motion.li key={p.id} variants={reveal && i < STAGGER_CARDS ? fadeUp : undefined}>
              <ProductCard product={p} priority={i < 4} onOpen={open} onIntent={intent} />
            </motion.li>
          ))}
        </motion.ul>
        <div ref={sentinel} className="flex min-h-24 items-center justify-center py-8 text-base text-fg-subtle">
          {list.loadingMore ? (
            <span role="status" className="inline-flex items-center gap-2">
              <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Loading more pieces…
            </span>
          ) : list.error && list.hasMore ? (
            <Button variant="outline" size="xl" onClick={loadMore}>
              {online ? 'Load more' : 'Offline. Try again when connected'}
            </Button>
          ) : !list.hasMore && list.items.length > CATALOGUE_PAGE_SIZE ? (
            'That’s everything. Ask our team if you’d like to see more.'
          ) : null}
        </div>
      </>
    );
  }

  const categories = facets.data?.categories ?? [];

  return (
    <>
      <div className="sticky top-0 z-sticky -mx-6 flex flex-col gap-4 bg-bg px-6 pb-4 pt-1 md:-mx-12 md:px-12">
        <h1 className="sr-only">Catalogue</h1>
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-[1_1_20rem]">
            <Input
              type="search"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-label="Search the catalogue"
              placeholder="Search lehengas, colours, styles…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              // Enter closes the on-screen keyboard; results already follow the typing.
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              leftIcon={<Search />}
              rightSlot={search ? <IconButton label="Clear search" icon={<X />} size="sm" onClick={() => setSearch('')} /> : undefined}
              className="h-16 rounded-full pl-12 pr-16 text-lg"
            />
          </div>
          <Button variant="outline" size="xl" leftIcon={<SlidersHorizontal className="size-5" />} onClick={() => setFiltersOpen(true)} onPointerDown={() => void FilterDrawer.preload()}>
            Filters{inDrawer > 0 && <span className="rounded-full bg-ink px-2 text-base tabular text-white group-hover:bg-white group-hover:text-fg">{inDrawer}</span>}
          </Button>
          <Button variant="outline" size="xl" leftIcon={<ArrowUpDown className="size-5" />} onClick={() => setSortOpen(true)} aria-label={`Sort: ${SORT_LABELS[filters.sort]}`}>
            {SORT_LABELS[filters.sort]}
          </Button>
        </div>

        {/* Categories and rent / buy: one swipeable row of chips. */}
        <div className="-mx-6 flex touch-pan-x gap-3 overflow-x-auto px-6 pb-1 [scrollbar-width:none] md:-mx-12 md:px-12" role="group" aria-label="Category and rent or buy">
          <Chip selected={!filters.category} onClick={() => set({ category: undefined })}>
            Everything
          </Chip>
          {categories.map((c) => (
            <Chip key={c.id} selected={filters.category === c.id} onClick={() => set({ category: filters.category === c.id ? undefined : c.id })}>
              {c.name}
            </Chip>
          ))}
          <span aria-hidden="true" className="mx-1 w-px shrink-0 self-stretch bg-line" />
          <Chip selected={filters.mode === 'rent'} onClick={() => set({ mode: filters.mode === 'rent' ? undefined : 'rent' })}>
            To rent
          </Chip>
          <Chip selected={filters.mode === 'sale'} onClick={() => set({ mode: filters.mode === 'sale' ? undefined : 'sale' })}>
            To buy
          </Chip>
        </div>

        {/* E11 on the kiosk: a calm line, not a banner. Loaded pieces stay browsable; the region exists before it fills so it's announced. */}
        <div role="status" aria-live="polite">
          {!online && (
            <p className="inline-flex items-center gap-2 text-base font-medium text-warning-text">
              <WifiOff className="size-5 shrink-0" aria-hidden="true" />
              We’re offline for a moment. Pieces already shown are still here; ask our team for anything else.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <p className="text-base text-fg-secondary" aria-live="polite">
            {list.pending ? 'Loading…' : `${list.total} ${list.total === 1 ? 'piece' : 'pieces'}`}
          </p>
          {active.map((a) => (
            <Chip key={a.key} removable onClick={a.remove}>
              {a.label}
            </Chip>
          ))}
          {narrowed && (
            <Button variant="ghost" size="xl" onClick={clearAll}>
              Clear all
            </Button>
          )}
        </div>
      </div>

      <div className="pt-2">{body}</div>

      <FilterDrawer
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        value={filters}
        q={q}
        facets={facets.data}
        onApply={(next) => setFilters(next)}
      />
      <SortDialog open={sortOpen} onOpenChange={setSortOpen} value={filters.sort} onChange={(sort) => set({ sort })} showPrices={showPrices} />
      <ProductDetail id={openProduct} onClose={() => setOpenProduct(null)} />
    </>
  );
}

