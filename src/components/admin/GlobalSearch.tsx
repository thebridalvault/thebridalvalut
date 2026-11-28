'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Loader2, Package, Receipt, Search, UserRound, X } from 'lucide-react';
import { lazyComponent } from '@/components/lazy';
import { StoreMoney } from '@/components/settings/StoreProvider';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useQuery } from '@/hooks/useQuery';
import { cn } from '@/lib/cn';
import { overlay } from '@/lib/motion';
import { api, errorMessage } from '@/services';

// Opened only from a search result, so it loads on first use instead of with every page.
const OrderDrawer = lazyComponent(() => import('./OrderDrawer').then((m) => m.OrderDrawer));

const MIN_CHARS = 2;
const PER_GROUP = 5;

interface Option {
  id: string;
  label: ReactNode;
  detail?: ReactNode;
  /** Text announced for the option. */
  text: string;
  run: () => void;
  more?: boolean;
}

interface Group {
  id: 'products' | 'customers' | 'orders';
  label: string;
  icon: ReactNode;
  options: Option[];
}

export interface GlobalSearchProps {
  /** Register "/" and Ctrl/⌘+K to focus this field. One instance per page should. */
  shortcut?: boolean;
  autoFocus?: boolean;
  /** Called after a result is chosen (e.g. to close a mobile search sheet). */
  onNavigate?: () => void;
  className?: string;
}

/**
 * Admin top-bar search over products (name, SKU, barcode; a result opens its page, D-111),
 * customers (name, phone, email) and orders (invoice number). ARIA 1.2 combobox with a
 * grouped listbox (D-76).
 */
export function GlobalSearch({ shortcut, autoFocus, onNavigate, className }: GlobalSearchProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderDrawerUsed, setOrderDrawerUsed] = useState(false);
  const q = useDebouncedValue(text.trim(), 250);
  const enabled = q.length >= MIN_CHARS;

  // Cached per query, so going back to an earlier search is instant; earlier results stay up while typing.
  const { data, error, pending } = useQuery(enabled ? `search:${q}` : null, () =>
    Promise.all([
      api.products.list({ q, pageSize: PER_GROUP }),
      api.customers.list({ q, pageSize: PER_GROUP }),
      api.orders.list({ q, pageSize: PER_GROUP }),
    ])
  );

  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
      if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcut]);

  function go(href: string) {
    setOpen(false);
    setText('');
    router.push(href);
    onNavigate?.();
  }

  const fresh = enabled && data !== undefined && !pending;
  const groups: Group[] = [];
  if (enabled && data) {
    const [products, customers, orders] = data;
    const enc = encodeURIComponent;
    groups.push({
      id: 'products',
      label: 'Products',
      icon: <Package />,
      options: [
        ...products.items.map((p) => ({
          id: `p-${p.id}`,
          label: p.name,
          detail: <span className="tabular">{p.sku}</span>,
          text: `${p.name}, product, ${p.sku}`,
          run: () => go(`/admin/inventory/${p.id}`),
        })),
        ...(products.total > PER_GROUP ? [{ id: 'p-more', label: `See all ${products.total} products`, text: `See all ${products.total} products`, more: true, run: () => go(`/admin/inventory?q=${enc(q)}`) }] : []),
      ],
    });
    groups.push({
      id: 'customers',
      label: 'Customers',
      icon: <UserRound />,
      options: [
        ...customers.items.map((c) => ({
          id: `c-${c.id}`,
          label: c.name,
          detail: <span className="tabular">{c.phone ?? c.email}</span>,
          text: `${c.name}, customer${c.phone ? `, ${c.phone}` : ''}`,
          // Straight to the profile: a live phone is masked (D-293), so it can't be searched again.
          run: () => go(`/admin/customers/${c.id}`),
        })),
        ...(customers.total > PER_GROUP ? [{ id: 'c-more', label: `See all ${customers.total} customers`, text: `See all ${customers.total} customers`, more: true, run: () => go(`/admin/customers?q=${enc(q)}`) }] : []),
      ],
    });
    groups.push({
      id: 'orders',
      label: 'Orders',
      icon: <Receipt />,
      options: orders.items.map((o) => ({
        id: `o-${o.id}`,
        label: <span className="tabular">{o.number}</span>,
        detail: (
          <>
            {o.kind === 'sale' ? 'Sale' : 'Booking'} · {o.customerName ?? 'Walk-in'} · <StoreMoney amount={o.total} />
          </>
        ),
        text: `${o.kind === 'sale' ? 'Sale invoice' : 'Booking'} ${o.number}, ${o.customerName ?? 'walk-in customer'}`,
        run: () => {
          // A rental order is its booking (D-191): open the booking page, where its receipts are.
          if (o.bookingId) return go(`/admin/bookings/${o.bookingId}`);
          setOpen(false);
          setOrderDrawerUsed(true);
          setOrderId(o.id);
        },
      })),
    });
  }
  const visible = groups.filter((g) => g.options.length > 0);
  const flat = visible.flatMap((g) => g.options);
  const activeIndex = Math.min(active, Math.max(0, flat.length - 1));
  const activeOption = open && flat.length ? flat[activeIndex] : undefined;
  const resultCount = fresh ? flat.filter((o) => !o.more).length : 0;

  let status: string | null = null;
  if (text.trim().length > 0 && text.trim().length < MIN_CHARS) status = `Type at least ${MIN_CHARS} characters.`;
  else if (enabled && (pending || q !== text.trim())) status = 'Searching…';
  else if (enabled && error) status = `Search isn’t available right now. ${errorMessage(error)}`;
  else if (fresh && flat.length === 0) status = `No products, customers or orders match “${q}”.`;

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (flat.length) setActive((activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length);
    } else if (e.key === 'Enter' && activeOption) {
      e.preventDefault();
      activeOption.run();
    } else if (e.key === 'Escape') {
      if (open && text) setOpen(false);
      else {
        setText('');
        inputRef.current?.blur();
      }
    }
  }

  const showPopup = open && text.trim().length > 0;

  return (
    <div className={cn('relative w-full', className)}>
      <Input
        ref={inputRef}
        role="combobox"
        aria-label="Search products, customers and orders"
        aria-expanded={showPopup}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeOption ? `${listId}-${activeOption.id}` : undefined}
        placeholder="Search products, customers, invoices"
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        leftIcon={<Search />}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        rightSlot={
          text ? (
            <IconButton label="Clear search" icon={<X />} size="sm" onMouseDown={(e) => e.preventDefault()} onClick={() => { setText(''); inputRef.current?.focus(); }} />
          ) : shortcut ? (
            <kbd className="pointer-events-none mr-1 hidden rounded-sm border border-line px-1.5 text-xs text-fg-subtle sm:inline">/</kbd>
          ) : undefined
        }
      />
      <p className="sr-only" aria-live="polite">
        {status ?? (fresh ? `${resultCount} ${resultCount === 1 ? 'result' : 'results'}. Use the arrow keys to choose.` : '')}
      </p>

      <AnimatePresence>
        {showPopup && (
          <motion.div
            variants={overlay}
            initial="hidden"
            animate="show"
            exit="exit"
            className="absolute inset-x-0 top-full z-overlay mt-1 max-h-[70vh] overflow-y-auto rounded-md border border-line bg-surface p-1 shadow-lg"
            onMouseDown={(e) => e.preventDefault()} // keep focus in the input
          >
            <div id={listId} role="listbox" aria-label="Search results">
              {visible.map((g) => (
                <div key={g.id} role="group" aria-labelledby={`${listId}-${g.id}`}>
                  <div id={`${listId}-${g.id}`} role="presentation" className="flex items-center gap-2 px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-fg-secondary [&_svg]:size-3.5">
                    <span aria-hidden="true">{g.icon}</span>
                    {g.label}
                  </div>
                  {g.options.map((o) => {
                    const selected = activeOption?.id === o.id;
                    return (
                      <div
                        key={o.id}
                        id={`${listId}-${o.id}`}
                        role="option"
                        aria-selected={selected}
                        aria-label={o.text}
                        onMouseEnter={() => setActive(flat.indexOf(o))}
                        onClick={o.run}
                        className={cn('flex min-h-target cursor-pointer items-center justify-between gap-3 rounded-sm px-3 py-1.5 text-sm', selected ? 'bg-surface-sunken' : 'hover:bg-surface-hover')}
                      >
                        <span className={cn('truncate', o.more ? 'font-medium text-fg-secondary' : 'font-medium text-fg')}>{o.label}</span>
                        {o.more ? <ArrowRight className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" /> : <span className="shrink-0 text-fg-subtle">{o.detail}</span>}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            {status && (
              <p className="flex items-center gap-2 px-3 py-3 text-sm text-fg-secondary">
                {status === 'Searching…' && (
                  <motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }} className="inline-flex">
                    <Loader2 className="size-4" aria-hidden="true" />
                  </motion.span>
                )}
                {status}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {orderDrawerUsed && <OrderDrawer orderId={orderId} onClose={() => setOrderId(null)} />}
    </div>
  );
}
