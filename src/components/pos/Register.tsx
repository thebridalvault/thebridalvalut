'use client';

import { useEffect, useRef, useState } from 'react';
import { CloudOff } from 'lucide-react';
import { lazyComponent } from '@/components/lazy';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/Toast';
import { useQuery } from '@/hooks/useQuery';
import { errorMessage, api } from '@/services';
import { usePosCart, usePosCartHydrated } from '@/stores/usePosCart';
import { CartPanel } from './CartPanel';
import { CheckoutPanel, type CheckoutPanelHandle } from './CheckoutPanel';
import { CustomerPanel, type CustomerPanelHandle, type NewCustomerPrefill } from './CustomerPanel';
import { PosProvider, usePos } from './PosContext';
import { useKioskQueueDrawer } from './queue-state';
import { RegisterSkeleton } from './RegisterSkeleton';
import type { DatesTarget } from './RentalDatesModal';
import { KioskQueue } from './KioskQueue';
import { ScanPanel } from './ScanPanel';
import { usePosActions } from './shortcuts';
import { useCartAvailability, useCartTotals, useFreshCartProducts } from './useCart';

/* Opened on demand: split out of the register's first load (D-94), preloaded on intent. */
const LazyDates = lazyComponent(() => import('./RentalDatesModal').then((m) => m.RentalDatesModal));
const LazyQuickAdd = lazyComponent(() => import('./CustomerQuickAdd').then((m) => m.CustomerQuickAdd));
const LazyDiscount = lazyComponent(() => import('./DiscountModal').then((m) => m.DiscountModal));
const LazyWishlist = lazyComponent(() => import('./WishlistModal').then((m) => m.WishlistModal));
const LazyShortcuts = lazyComponent(() => import('./ShortcutsModal').then((m) => m.ShortcutsModal));
const LazyConfirmation = lazyComponent(() => import('./Confirmation').then((m) => m.Confirmation), RegisterSkeleton);

/** P-01 register: scan and search, cart, customer and checkout on one screen (Phase 5). */
/** `wishlistCode`: P-02, /pos?wishlist=<code> (a shared link or a phone camera reading the kiosk QR) opens the loader with it. */
export function Register({ wishlistCode }: { wishlistCode?: string } = {}) {
  const hydrated = usePosCartHydrated();
  const settings = useQuery('pos:settings', () => api.settings.getPos());
  const completedOrderIds = usePosCart((s) => s.completedOrderIds);

  // The confirmation is the next screen after every checkout: fetch its code while idle.
  useEffect(() => {
    const id = window.setTimeout(() => void LazyConfirmation.preload(), 1500);
    return () => window.clearTimeout(id);
  }, []);

  if (!settings.data) {
    if (settings.error && !settings.loading) {
      return (
        <EmptyState
          tone="error"
          size="comfortable"
          icon={<CloudOff />}
          title="The register couldn’t load the store settings"
          description={`${errorMessage(settings.error)} Prices, tax and payment methods come from them, so the register waits. Your cart is kept.`}
          action={<Button variant="dark" onClick={settings.reload}>Try again</Button>}
        />
      );
    }
    return <RegisterSkeleton />;
  }
  if (!hydrated) return <RegisterSkeleton />;

  return <PosProvider settings={settings.data}>{completedOrderIds?.length ? <LazyConfirmation orderIds={completedOrderIds} /> : <RegisterScreen wishlistCode={wishlistCode} />}</PosProvider>;
}

type Overlay = 'dates' | 'quickAdd' | 'discount' | 'wishlist' | 'help';

function RegisterScreen({ wishlistCode }: { wishlistCode?: string }) {
  const { settings, isAdmin, staffName, money } = usePos();
  const { toast } = useToast();
  const lines = usePosCart((s) => s.lines);
  const activeLineId = usePosCart((s) => s.activeLineId);
  const removeLine = usePosCart((s) => s.removeLine);
  const restoreLine = usePosCart((s) => s.restoreLine);
  const hold = usePosCart((s) => s.hold);
  const clearCart = usePosCart((s) => s.clearCart);
  useFreshCartProducts(lines);
  const availability = useCartAvailability(lines);
  const totals = useCartTotals();

  const [datesFor, setDatesFor] = useState<DatesTarget | null>(null);
  const [quickAdd, setQuickAdd] = useState<{ open: boolean; prefill: string | NewCustomerPrefill }>({ open: false, prefill: '' });
  const [discountOpen, setDiscountOpen] = useState(false);
  const [wishlist, setWishlist] = useState<{ open: boolean; code?: string }>(() => (wishlistCode ? { open: true, code: wishlistCode } : { open: false }));
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  // Lazy overlays mount on first use and stay mounted, so they can animate out.
  const [used, setUsed] = useState<Set<Overlay>>(() => new Set(wishlistCode ? ['wishlist'] : []));
  const markUsed = (o: Overlay) => setUsed((s) => (s.has(o) ? s : new Set(s).add(o)));
  const customerRef = useRef<CustomerPanelHandle>(null);
  const checkoutRef = useRef<CheckoutPanelHandle>(null);

  // E25: settings changed while a cart is open. Totals already follow; say so once.
  const version = useRef(settings.version);
  useEffect(() => {
    if (settings.version === version.current) return;
    version.current = settings.version;
    if (usePosCart.getState().lines.length) toast({ tone: 'info', title: 'Store settings changed', description: 'Prices, tax and deposits in this cart now use the new settings.' });
  }, [settings.version, toast]);

  const canDiscount = isAdmin || settings.staffMaxDiscountPercent > 0;

  function pickDates(lineId: string) {
    markUsed('dates');
    setDatesFor({ kind: 'line', lineId });
  }

  /** One date range for every rental line (D-211). */
  function pickAllDates() {
    markUsed('dates');
    setDatesFor({ kind: 'all' });
  }

  function remove(lineId: string) {
    const r = removeLine(lineId);
    if (!r) return;
    toast({ tone: 'info', title: `Removed ${r.line.product.name}`, duration: 6000, action: { label: 'Undo', onClick: () => restoreLine(r.line, r.index) } });
  }

  function holdCart() {
    const h = hold(staffName);
    if (h) toast({ tone: 'success', title: `Cart held${h.customer ? ` for ${h.customer.name}` : ''}`, description: 'Resume it from Held carts at the top. Nothing is reserved meanwhile.', duration: 4000 });
    else toast({ tone: 'info', title: 'The cart is empty', duration: 2500 });
  }

  function openWishlist(code?: string) {
    markUsed('wishlist');
    setWishlist({ open: true, code });
  }

  function openDiscount() {
    if (!lines.length) return;
    if (!canDiscount) return void toast({ tone: 'info', title: 'Only an admin can give a discount at this store.', duration: 3500 });
    markUsed('discount');
    setDiscountOpen(true);
  }

  usePosActions({
    help: () => {
      markUsed('help');
      setHelpOpen(true);
    },
    customer: () => customerRef.current?.focusSearch(),
    checkout: () => checkoutRef.current?.checkout(),
    discount: openDiscount,
    hold: holdCart,
    'remove-line': () => {
      const id = activeLineId ?? lines.at(-1)?.id;
      if (id) remove(id);
    },
    'cancel-sale': () => lines.length && setConfirmClear(true),
    // D-186: F9 opens the kiosk queue; a scanned QR still opens the code loader directly.
    wishlist: () => useKioskQueueDrawer.getState().setOpen(true),
  });

  const hasRental = lines.some((l) => l.mode === 'rental');

  return (
    <div className="grid h-full min-h-0 gap-3 lg:grid-cols-[minmax(17rem,1fr)_minmax(0,1.45fr)_minmax(19rem,1fr)]">
      {/* A scanned QR opens the code loader; the button (like F9) opens the queue. */}
      <ScanPanel onWishlistCode={(code) => (code ? openWishlist(code) : useKioskQueueDrawer.getState().setOpen(true))} onWishlistIntent={() => void LazyWishlist.preload()} />

      <CartPanel
        totals={totals}
        availability={availability.byLine}
        onPickDates={pickDates}
        onPickAllDates={pickAllDates}
        onDatesIntent={() => void LazyDates.preload()}
        onRemove={remove}
        onHold={holdCart}
        onClear={() => setConfirmClear(true)}
      />

      <div className="flex min-h-0 flex-col gap-3">
        <CustomerPanel
          ref={customerRef}
          required={hasRental}
          onNew={(prefill) => {
            markUsed('quickAdd');
            setQuickAdd({ open: true, prefill });
          }}
          onNewIntent={() => void LazyQuickAdd.preload()}
        />
        <CheckoutPanel
          ref={checkoutRef}
          totals={totals}
          availability={availability.byLine}
          onDiscount={openDiscount}
          onFocusCustomer={() => customerRef.current?.focusSearch()}
          onPickDates={pickDates}
          onPickAllDates={pickAllDates}
          onReloadAvailability={availability.reload}
        />
      </div>

      {used.has('dates') && <LazyDates target={datesFor} onClose={() => setDatesFor(null)} />}
      {used.has('quickAdd') && <LazyQuickAdd open={quickAdd.open} prefill={quickAdd.prefill} onOpenChange={(open) => setQuickAdd((q) => ({ ...q, open }))} />}
      {used.has('discount') && <LazyDiscount open={discountOpen} onOpenChange={setDiscountOpen} subtotal={totals.subtotal} />}
      {used.has('wishlist') && <LazyWishlist open={wishlist.open} initialCode={wishlist.code} onOpenChange={(open) => setWishlist((w) => ({ ...w, open }))} />}
      {used.has('help') && <LazyShortcuts open={helpOpen} onOpenChange={setHelpOpen} />}
      <KioskQueue />
      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Cancel this sale?"
        description={`All ${lines.length} ${lines.length === 1 ? 'line' : 'lines'} (${money(totals.total)}), the customer and any discount are cleared. Nothing was reserved or charged.`}
        confirmLabel="Clear the cart"
        cancelLabel="Keep the cart"
        destructive
        onConfirm={() => {
          clearCart();
          setConfirmClear(false);
        }}
      />
    </div>
  );
}
