'use client';

import { useState } from 'react';
import { Archive, FolderInput } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { invalidate } from '@/hooks/useQuery';
import { productKey } from './keys';
import { api, errorMessage, isApiError, type CategoryDTO, type ProductBulkResult } from '@/services';

export interface ProductRef {
  id: string;
  name: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Refreshes every view a status or category change touches. */
export function refreshProducts(ids: string[]) {
  void invalidate('products:');
  void invalidate('categories');
  for (const id of ids) {
    void invalidate(productKey(id));
    void invalidate(`availability:${id}`);
  }
}

function resultText(r: ProductBulkResult, verb: string) {
  const parts = [r.updated ? `${plural(r.updated, 'product')} ${verb}` : `Nothing ${verb}`];
  if (r.skipped.length) parts.push(`${r.skipped.length} skipped (${r.skipped[0]!.reason.toLowerCase()}${r.skipped.length > 1 ? ', …' : ''})`);
  return parts.join(' · ');
}

/** Activate needs no confirmation: it only makes products bookable again. */
export function useActivateProducts() {
  const { toast } = useToast();
  return async (products: ProductRef[]) => {
    try {
      const r = await api.products.bulk({ ids: products.map((p) => p.id), action: 'activate' });
      refreshProducts(products.map((p) => p.id));
      toast({ tone: r.updated ? 'success' : 'info', title: resultText(r, 'activated'), description: products.length === 1 ? products[0]!.name : undefined });
      return r;
    } catch (e) {
      toast({ tone: 'error', title: 'Not activated', description: errorMessage(e) });
      return null;
    }
  };
}

/**
 * Deactivate one or more products (status → inactive). If any have upcoming bookings the
 * server answers PRODUCTS_HAVE_BOOKINGS, and the dialog lists them and asks again (E19).
 * Bookings already made stay valid; the product just can't be booked or sold again.
 */
export function DeactivateDialog({ products, open, onOpenChange, onDone }: { products: ProductRef[]; open: boolean; onOpenChange: (open: boolean) => void; onDone?: (r: ProductBulkResult) => void }) {
  const { toast } = useToast();
  const [held, setHeld] = useState<{ id: string; name: string; bookingCount: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const one = products.length === 1;

  function close(next: boolean) {
    if (busy) return;
    if (!next) {
      setHeld(null);
      setError(null);
    }
    onOpenChange(next);
  }

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.products.bulk({ ids: products.map((p) => p.id), action: 'deactivate', confirmFutureBookings: held !== null });
      refreshProducts(products.map((p) => p.id));
      toast({ tone: r.updated ? 'success' : 'info', title: resultText(r, 'deactivated'), description: one ? products[0]!.name : undefined });
      setHeld(null);
      onOpenChange(false);
      onDone?.(r);
    } catch (e) {
      if (isApiError(e, 'PRODUCTS_HAVE_BOOKINGS')) setHeld((e.details?.products as typeof held) ?? []);
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={close}
      size="sm"
      dismissible={!busy}
      title={held ? 'These have upcoming bookings' : one ? `Deactivate “${products[0]?.name}”?` : `Deactivate ${plural(products.length, 'product')}?`}
      description={held ? undefined : 'Inactive products are hidden from the POS and kiosk and can’t be booked or sold. You can activate them again at any time.'}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="dark" leftIcon={<Archive className="size-4" />} loading={busy} loadingText="Deactivating" onClick={run}>
            {held ? 'Deactivate anyway' : one ? 'Deactivate' : `Deactivate ${products.length}`}
          </Button>
        </>
      }
    >
      {held && (
        <div className="flex flex-col gap-3">
          <p>Their bookings stay valid and will still be picked up and returned. Only new bookings stop.</p>
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line text-sm">
            {held.map((h) => (
              <li key={h.id} className="flex justify-between gap-4 px-3 py-2">
                <span className="font-medium text-fg">{h.name}</span>
                <span className="tabular text-fg-secondary">{plural(h.bookingCount, 'booking')}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <Alert tone="error" title="Not deactivated" className="mt-3">
          {error}
        </Alert>
      )}
    </Modal>
  );
}

export function CategoryDialog({
  products,
  categories,
  open,
  onOpenChange,
  onDone,
}: {
  products: ProductRef[];
  categories: CategoryDTO[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone?: (r: ProductBulkResult) => void;
}) {
  const { toast } = useToast();
  const [category, setCategory] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    if (!category) return setError('Choose a category.');
    setBusy(true);
    setError(null);
    try {
      const r = await api.products.bulk({ ids: products.map((p) => p.id), action: 'set_category', category });
      refreshProducts(products.map((p) => p.id));
      toast({ tone: 'success', title: resultText(r, 'moved'), description: `to ${categories.find((c) => c.id === category)?.name}` });
      onOpenChange(false);
      setCategory('');
      onDone?.(r);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      size="sm"
      dismissible={!busy}
      title={`Change the category of ${plural(products.length, 'product')}`}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="dark" leftIcon={<FolderInput className="size-4" />} loading={busy} loadingText="Moving" onClick={run}>
            Move
          </Button>
        </>
      }
    >
      <FormField label="New category" error={error ?? undefined} required>
        <Select value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Choose a category" options={categories.map((c) => ({ value: c.id, label: c.name }))} />
      </FormField>
    </Modal>
  );
}
