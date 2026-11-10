'use client';

import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { pagedKey } from '@/hooks/usePagedList';
import { useQuery } from '@/hooks/useQuery';
import { api, type KioskFacets } from '@/services';
import { Chip } from './Chip';
import { kioskKeys } from './data';
import { bandLabel, EMPTY_FILTERS, priceBands, sameBand, toggleIn, toQuery, type Filters } from './filters';
import { useKiosk } from './KioskSession';

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="flex flex-col gap-4 border-t border-line pt-6 first:border-t-0 first:pt-0">
      <h3 id={id} className="font-display text-2xl font-medium text-fg">
        {title}
      </h3>
      <div role="group" aria-labelledby={id} className="flex flex-wrap gap-3">
        {children}
      </div>
    </section>
  );
}

interface FilterDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: Filters;
  /** The search in effect, so the count matches what "Show" will list. */
  q: string;
  facets?: KioskFacets;
  onApply: (filters: Filters) => void;
}

/** The choices are a draft until "Show N pieces", which counts them live. */
function Body({ value, q, facets, onApply, onOpenChange }: Omit<FilterDrawerProps, 'open'>) {
  const { settings, money } = useKiosk();
  const [draft, setDraft] = useState(value);
  const query = toQuery(draft, q);
  const count = useQuery(pagedKey(`${kioskKeys.catalogue}-count`, query, 1, 1), () => api.kiosk.catalogue({ ...query, page: 1, pageSize: 1 }));
  const total = count.data?.total;
  const bands = settings?.showPrices && facets?.price ? priceBands(facets.price, settings.currencyMinorDigits) : [];
  const set = (patch: Partial<Filters>) => setDraft((d) => ({ ...d, ...patch }));

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex flex-1 flex-col gap-6 pb-6">
        {!facets && <p className="text-base text-fg-secondary">Loading the choices…</p>}
        {facets && facets.tags.length > 0 && (
          <Group title="Style">
            {facets.tags.map((t) => (
              <Chip key={t} selected={draft.tags.includes(t)} onClick={() => set({ tags: toggleIn(draft.tags, t) })}>
                {t}
              </Chip>
            ))}
          </Group>
        )}
        {facets && facets.colours.length > 0 && (
          <Group title="Colour">
            {facets.colours.map((c) => (
              <Chip key={c} selected={draft.colours.includes(c)} onClick={() => set({ colours: toggleIn(draft.colours, c) })}>
                {c}
              </Chip>
            ))}
          </Group>
        )}
        {facets && facets.sizes.length > 0 && (
          <Group title="Size">
            {facets.sizes.map((s) => (
              <Chip key={s} selected={draft.sizes.includes(s)} onClick={() => set({ sizes: toggleIn(draft.sizes, s) })}>
                {s}
              </Chip>
            ))}
          </Group>
        )}
        {bands.length > 0 && (
          <Group title={draft.mode === 'rent' ? 'Rental price' : draft.mode === 'sale' ? 'Price' : 'Price (rent or buy)'}>
            {bands.map((b) => (
              <Chip key={`${b.min}-${b.max}`} selected={sameBand(draft.price, b)} onClick={() => set({ price: sameBand(draft.price, b) ? undefined : b })}>
                {bandLabel(b, money)}
              </Chip>
            ))}
          </Group>
        )}
      </div>
      {/* Stays at the foot of the drawer while the choices scroll. */}
      <div className="sticky -bottom-4 -mx-5 -mb-4 flex gap-3 border-t border-line bg-surface px-5 py-4">
        <Button variant="ghost" size="xl" onClick={() => setDraft((d) => ({ ...EMPTY_FILTERS, category: d.category, mode: d.mode, sort: d.sort }))}>
          Clear
        </Button>
        <Button
          size="xl"
          className="flex-1"
          disabled={total === 0}
          disabledReason="Nothing matches. Try fewer choices."
          onClick={() => {
            onApply(draft);
            onOpenChange(false);
          }}
        >
          <span aria-live="polite">{total === undefined ? 'Show pieces' : total === 0 ? 'Nothing matches' : `Show ${total} ${total === 1 ? 'piece' : 'pieces'}`}</span>
        </Button>
      </div>
    </div>
  );
}

/** K-03 filters: style, colour, size and price. Category and rent / buy stay on the toolbar. */
export function FilterDrawer({ open, onOpenChange, ...rest }: FilterDrawerProps) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="Filters" side="left" className="max-w-[34rem]">
      <Body {...rest} onOpenChange={onOpenChange} />
    </Drawer>
  );
}
