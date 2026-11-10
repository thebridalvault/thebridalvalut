'use client';

import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Mail, Phone, Ruler, UserPlus, UserRound, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Combobox } from '@/components/ui/Combobox';
import { IconButton } from '@/components/ui/IconButton';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useQuery } from '@/hooks/useQuery';
import { cn } from '@/lib/cn';
import { api, errorMessage, type CustomerDTO } from '@/services';
import { MEASUREMENT_FIELDS } from '@/validators/customer';
import { usePosCart } from '@/stores/usePosCart';

export interface NewCustomerPrefill {
  name?: string;
  phone?: string;
}

export interface CustomerPanelHandle {
  /** F3: show the search (switching away from the chosen customer) and focus it. */
  focusSearch: () => void;
}

export interface CustomerPanelProps {
  required: boolean;
  /** A search text, or the name and phone from a kiosk list (D-186). */
  onNew: (prefill: string | NewCustomerPrefill) => void;
  onNewIntent: () => void;
}

const describe = (c: CustomerDTO) => [c.phone, c.email].filter(Boolean).join(' · ');

/** Customer on the order (P-03 CustomerPicker, D-125): search by phone or name, recents, quick add. */
export const CustomerPanel = forwardRef<CustomerPanelHandle, CustomerPanelProps>(function CustomerPanel({ required, onNew, onNewIntent }, ref) {
  const customer = usePosCart((s) => s.customer);
  const setCustomer = usePosCart((s) => s.setCustomer);
  const recent = usePosCart((s) => s.recentCustomers);
  const wishlist = usePosCart((s) => s.wishlist);
  const [changing, setChanging] = useState(false);
  const [text, setText] = useState('');
  const q = useDebouncedValue(text.trim(), 200);
  const input = useRef<HTMLInputElement>(null);

  const search = useQuery(q.length >= 2 ? `pos:customers:${q}` : null, () => api.customers.list({ q, pageSize: 8 }));
  const showSearch = !customer || changing;
  // Options always match what's typed: recents only for an empty field, results only once the
  // debounced query has caught up, so a quick Enter can never pick a customer for older text.
  const typed = text.trim();
  const pool = !typed ? recent : typed === q && q.length >= 2 && !search.stale ? (search.data?.items ?? []) : [];

  useImperativeHandle(ref, () => ({
    focusSearch() {
      setChanging(true);
      // After the search field renders.
      window.setTimeout(() => input.current?.focus(), 0);
    },
  }));

  function choose(id: string | null) {
    const c = pool.find((x) => x.id === id);
    if (!c) return;
    setCustomer(c);
    setChanging(false);
    setText('');
  }

  return (
    <section aria-labelledby="customer-heading" className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-3">
      <div className="flex items-center gap-2">
        <h2 id="customer-heading" className="text-base font-semibold text-fg">
          Customer
        </h2>
        <kbd className="rounded-sm border border-line-strong px-1 text-xs text-fg-subtle">F3</kbd>
        {required && !customer && <span className="ml-auto text-sm font-medium text-warning-text">Required for rentals</span>}
      </div>

      {showSearch ? (
        <>
          <label htmlFor="pos-customer" className="sr-only">
            Search customers by phone or name
          </label>
          <Combobox
            ref={input}
            id="pos-customer"
            value={null}
            onValueChange={choose}
            onInputChange={setText}
            options={pool.map((c) => ({ value: c.id, label: c.name, description: describe(c) }))}
            placeholder="Phone or name…"
            loading={search.loading && q.length >= 2}
            emptyText={
              q.length < 2
                ? 'Type 2 or more letters or digits.'
                : search.error
                  ? errorMessage(search.error)
                  : `No customer matches “${q}”. Add them as new.`
            }
          />
          {q.length < 2 && recent.length > 0 && <p className="text-xs text-fg-subtle">Open the list for recent customers on this terminal.</p>}
          {wishlist?.customerName && wishlist.phone && !customer ? (
            // D-186: a kiosk list with a number we don't know yet: one tap to add them.
            <div className="flex flex-col gap-2 rounded-md border border-ink bg-surface-muted p-2.5">
              <p className="text-sm text-fg">
                <span className="font-semibold">From the kiosk:</span> {wishlist.customerName} · <span className="tabular">{wishlist.phone}</span>
                <span className="block text-xs text-fg-secondary">Not on file yet. Check the name and number with the customer.</span>
              </p>
              <Button size="sm" variant="dark" lift={false} leftIcon={<UserPlus className="size-4" />} onClick={() => onNew({ name: wishlist.customerName, phone: wishlist.phone })} onPointerEnter={onNewIntent} onFocus={onNewIntent} className="self-start">
                Add as new customer
              </Button>
            </div>
          ) : (
            wishlist?.customerName && <p className="text-xs text-fg-secondary">The kiosk list is from “{wishlist.customerName}”.</p>
          )}
          <div className="flex gap-2">
            <Button size="sm" variant="outline" lift={false} leftIcon={<UserPlus className="size-4" />} onClick={() => onNew(text.trim())} onPointerEnter={onNewIntent} onFocus={onNewIntent}>
              New customer
            </Button>
            {changing && customer && (
              <Button size="sm" variant="ghost" lift={false} onClick={() => { setChanging(false); setText(''); }}>
                Keep {customer.name}
              </Button>
            )}
          </div>
        </>
      ) : (
        <CustomerCard customer={customer!} onChange={() => { setChanging(true); window.setTimeout(() => input.current?.focus(), 0); }} onRemove={() => setCustomer(null)} />
      )}
    </section>
  );
});

function CustomerCard({ customer: c, onChange, onRemove }: { customer: CustomerDTO; onChange: () => void; onRemove: () => void }) {
  const measured = MEASUREMENT_FIELDS.filter((f) => c.measurements?.[f.key] !== undefined);
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-fg-secondary" aria-hidden="true">
        <UserRound className="size-5" />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="text-base font-semibold text-fg">{c.name}</p>
        {c.phone && (
          <p className="flex items-center gap-1.5 text-fg-secondary tabular">
            <Phone className="size-3.5" aria-hidden="true" />
            {c.phone}
          </p>
        )}
        {c.email && (
          <p className="flex items-center gap-1.5 truncate text-fg-secondary">
            <Mail className="size-3.5" aria-hidden="true" />
            {c.email}
          </p>
        )}
        {measured.length > 0 && (
          <p className="flex items-center gap-1.5 text-fg-secondary tabular">
            <Ruler className="size-3.5" aria-hidden="true" />
            {measured.map((f) => `${f.label} ${c.measurements![f.key]} cm`).join(' · ')}
          </p>
        )}
        {c.notes && <p className={cn('mt-1 rounded-sm bg-surface-muted px-2 py-1 text-fg-secondary')}>{c.notes}</p>}
      </div>
      <div className="flex shrink-0 gap-1">
        <Button size="sm" variant="ghost" lift={false} onClick={onChange}>
          Change
        </Button>
        <IconButton label={`Remove ${c.name} from this order`} icon={<X />} size="sm" variant="ghost" onClick={onRemove} />
      </div>
    </div>
  );
}
