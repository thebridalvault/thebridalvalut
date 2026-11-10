'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Gift, Search } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ProductImage } from '@/components/ui/ProductImage';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useOnline } from '@/hooks/useOnline';
import { cn } from '@/lib/cn';
import { api, errorMessage, isApiError, type WishlistDTO, type WishlistItem } from '@/services';
import { WISHLIST_CODE_PATTERN } from '@/validators/booking';
import { usePos } from './PosContext';
import { useOpenWishlist } from './useOpenWishlist';

export interface WishlistModalProps {
  open: boolean;
  /** Prefilled from a scanned QR (TBV-WL:<code>). */
  initialCode?: string;
  onOpenChange: (open: boolean) => void;
}

/** P-02 on the register (Phase 8 makes the codes; mocked now, D-134). */
export function WishlistModal({ open, initialCode, onOpenChange }: WishlistModalProps) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} size="lg" title="Load a kiosk wishlist" description="Ask the customer for the 6-character code on the kiosk screen, or scan its QR code.">
      {open && <WishlistBody key={initialCode ?? ''} initialCode={initialCode} onDone={() => onOpenChange(false)} />}
    </Modal>
  );
}

type Loaded = { wishlist: WishlistDTO; items: WishlistItem[] };

function WishlistBody({ initialCode, onDone }: { initialCode?: string; onDone: () => void }) {
  const { day, money } = usePos();
  const online = useOnline();
  const { toast } = useToast();
  const opener = useOpenWishlist();
  const [code, setCode] = useState(initialCode ?? '');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<'look' | 'add' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [claimed, setClaimed] = useState<string | null>(null);
  const valid = WISHLIST_CODE_PATTERN.test(code);

  async function look(raw = code) {
    const c = raw.trim().toUpperCase();
    if (!WISHLIST_CODE_PATTERN.test(c)) return setError('Codes are 6 letters and digits, like K7M2QX (no O, 0, I, L or 1).');
    setError(null);
    setClaimed(null);
    setBusy('look');
    try {
      const res = await api.wishlists.get(c);
      setLoaded(res);
      setPicked(new Set(res.items.filter((i) => i.available).map((i) => i.product.id)));
      if (res.wishlist.status === 'claimed') setClaimed('Another staff member has already loaded this wishlist.');
    } catch (e) {
      setLoaded(null);
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  /** The shared open flow (D-186): earlier-list warning, hold, claim, modes, customer. */
  async function add() {
    if (!loaded) return;
    setBusy('add');
    setError(null);
    const ok = await opener.run(loaded.wishlist.code, { loaded, only: picked });
    setBusy(null);
    if (ok) onDone();
  }

  // A scanned QR opens with its code: look it up straight away.
  useEffect(() => {
    if (!initialCode || !WISHLIST_CODE_PATTERN.test(initialCode)) return;
    const id = window.setTimeout(() => void look(initialCode), 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the code it opened with
  }, []);

  const unavailable = loaded?.items.filter((i) => !i.available).length ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <form
        noValidate
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void look();
        }}
      >
        <FormField label="Wishlist code" className="flex-1" error={error ?? undefined}>
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            maxLength={6}
            className="font-mono text-2xl uppercase tracking-[0.3em]"
            placeholder="K7M2QX"
          />
        </FormField>
        <Button type="submit" variant="dark" leftIcon={<Search className="size-4" />} loading={busy === 'look'} loadingText="Looking up" disabled={!valid || !online} disabledReason={!online ? 'You’re offline.' : 'Enter all 6 characters'}>
          Look up
        </Button>
      </form>

      {busy === 'look' && !loaded && <Skeleton className="h-40" />}

      {loaded && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-fg-secondary">
            <span className="font-semibold text-fg">{loaded.wishlist.customerName}’s wishlist</span> · <span className="tabular">{loaded.wishlist.phone}</span>
            {loaded.wishlist.eventDate ? ` · event on ${day(loaded.wishlist.eventDate, { weekday: 'short', day: 'numeric', month: 'long' })}` : ''} · {loaded.items.length} items
          </p>
          {claimed && <Alert tone="warning" title="Already loaded">{claimed}</Alert>}
          {unavailable > 0 && !claimed && <Alert tone="info">{unavailable === 1 ? 'One item is' : `${unavailable} items are`} no longer available and can’t be added.</Alert>}
          <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto" aria-label="Wishlist items">
            {loaded.items.map((i) => (
              <li key={i.product.id} className={cn('flex items-center gap-3 rounded-md border border-line p-2', !i.available && 'bg-surface-muted')}>
                <Checkbox
                  compact
                  label={`Add ${i.product.name}`}
                  checked={i.available && picked.has(i.product.id)}
                  disabled={!i.available || Boolean(claimed)}
                  onChange={(e) =>
                    setPicked((s) => {
                      const next = new Set(s);
                      if (e.target.checked) next.add(i.product.id);
                      else next.delete(i.product.id);
                      return next;
                    })
                  }
                />
                <ProductImage src={i.product.images[0]?.url} alt="" sizes="40px" emptyLabel="" className={cn('h-12 w-9 shrink-0 rounded-sm', !i.available && 'opacity-50')} />
                <span className={cn('min-w-0 flex-1', !i.available && 'text-fg-disabled')}>
                  <span className={cn('block truncate font-medium', i.available ? 'text-fg' : 'line-through')}>{i.product.name}</span>
                  <span className="text-xs tabular">
                    {i.available
                      ? i.mode === 'rent'
                        ? `To rent${i.product.rentalPrice !== undefined ? ` · ${money(i.product.rentalPrice)}` : ''}`
                        : `To buy${i.product.salePrice !== undefined ? ` · ${money(i.product.salePrice)}` : ''}`
                      : `Unavailable: ${i.reason}`}
                  </span>
                  {i.available && i.wantedEarlierBy && (
                    <span className="flex items-center gap-1 text-xs font-medium text-warning-text">
                      <AlertTriangle className="size-3.5" aria-hidden="true" /> {i.wantedEarlierBy.customerName} asked for it first
                    </span>
                  )}
                  {i.note && <span className="block text-xs italic text-fg-secondary">Customer’s note: “{i.note}”</span>}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <Button variant="ghost" onClick={onDone}>
              Cancel
            </Button>
            <Button variant="dark" leftIcon={<Gift className="size-4" />} onClick={() => void add()} loading={busy === 'add'} loadingText="Adding" disabled={!picked.size || Boolean(claimed) || !online} disabledReason={claimed ? 'Already loaded' : 'Choose at least one item'}>
              Add {picked.size} to cart
            </Button>
          </div>
        </div>
      )}
      {opener.dialog}
    </div>
  );
}
