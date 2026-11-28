'use client';

import { useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from '@/components/auth/SessionProvider';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/Toast';
import { invalidate } from '@/hooks/useQuery';
import { phoneKey } from '@/lib/customer-constants';
import { formatDayLabel, formatInstant } from '@/lib/day';
import { api, errorMessage, isApiError, type WishlistDTO, type WishlistItem } from '@/services';
import { toCartProduct, usePosCart } from '@/stores/usePosCart';
import { QUEUE_KEY } from './queue-state';


type Loaded = { wishlist: WishlistDTO; items: WishlistItem[] };

interface Ask {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  resolve: (yes: boolean) => void;
}

/** "Priya Sharma" → "Priya". */
const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * Opens a kiosk list as the sale on the counter (D-186): the same steps for the POS queue, a typed
 * code and a scanned QR.
 *   1. Pieces an earlier list asked for first: confirm (first come, first served, D-188).
 *   2. A sale already on the counter: confirm, then hold it (D-138). Nothing is lost.
 *   3. Claim the list (atomic: a second terminal gets WISHLIST_CLAIMED, E14).
 *   4. Lines in the customer's chosen mode, priced live; unavailable pieces left out (E12).
 *   5. A phone already on file attaches that customer; a new one waits in the customer panel for
 *      one tap ("Add as new customer").
 * Returns `run(code, { loaded?, only? })` and the confirm dialog to render.
 */
export function useOpenWishlist() {
  const { session } = useSession();
  const { toast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const staffName = session?.user.name ?? 'Staff';

  const confirm = (a: Omit<Ask, 'resolve'>) => new Promise<boolean>((resolve) => setAsk({ ...a, resolve }));

  async function run(code: string, opts: { loaded?: Loaded; only?: Set<string> } = {}): Promise<boolean> {
    setBusy(code);
    try {
      const loaded = opts.loaded ?? (await api.wishlists.get(code));
      const { wishlist } = loaded;
      const items = loaded.items.filter((i) => i.available && (!opts.only || opts.only.has(i.product.id)));
      const name = first(wishlist.customerName);

      const contested = items.filter((i) => i.wantedEarlierBy);
      if (contested.length) {
        const yes = await confirm({
          title: contested.length === 1 ? `${contested[0]!.wantedEarlierBy!.customerName} asked for this first` : 'Other customers asked for some of these first',
          description: (
            <span className="flex flex-col gap-2">
              <span className="flex flex-col gap-1">
                {contested.map((i) => (
                  <span key={i.product.id}>
                    <span className="font-medium text-fg">{i.product.name}</span>: {i.wantedEarlierBy!.customerName}’s list, sent {formatInstant(i.wantedEarlierBy!.createdAt, { hour: 'numeric', minute: '2-digit' })} (earlier).
                  </span>
                ))}
              </span>
              <span>Serve the earlier list first, or open this one if their dates are different or the other customer has left. Checkout still blocks a real clash.</span>
            </span>
          ),
          confirmLabel: `Open ${name}’s list anyway`,
        });
        if (!yes) return false;
      }

      const cart = usePosCart.getState();
      const holding = cart.lines.length > 0;
      if (holding) {
        const yes = await confirm({
          title: `Hold the current sale and open ${name}’s list?`,
          description: `The sale on the counter${cart.customer ? ` for ${cart.customer.name}` : ''} goes to Held carts with its items. Resume it from there when you’re done.`,
          confirmLabel: 'Hold and open',
        });
        if (!yes) return false;
      }

      try {
        await api.wishlists.claim(wishlist.code);
      } catch (e) {
        void invalidate(QUEUE_KEY);
        if (isApiError(e, 'WISHLIST_CLAIMED')) {
          const at = typeof e.details?.claimedAt === 'string' ? formatInstant(e.details.claimedAt, { hour: 'numeric', minute: '2-digit' }) : null;
          toast({ tone: 'warning', title: `${String(e.details?.claimedBy ?? 'Someone')} already opened this list${at ? ` at ${at}` : ''}`, description: 'Check with them before billing it again.' });
        } else toast({ tone: 'error', title: 'Couldn’t open the list', description: errorMessage(e) });
        return false;
      }

      const store = usePosCart.getState();
      if (holding) store.hold(staffName);
      else store.clearCart();
      for (const i of items) store.addProduct(toCartProduct(i.product), { mode: i.mode === 'rent' ? 'rental' : 'sale' });
      store.setWishlist({ code: wishlist.code, customerName: wishlist.customerName, phone: wishlist.phone, eventDate: wishlist.eventDate });

      // The customer: one on file with this number, or a one-tap "Add as new customer" in the panel.
      let attached: string | null = null;
      const found = await api.customers.list({ q: phoneKey(wishlist.phone), pageSize: 10 }).catch(() => null);
      // Live lists mask phones to the last four digits (B4) and the search itself matches the whole
      // number, so a listed phone only has to end the kiosk's number.
      const wanted = phoneKey(wishlist.phone);
      const match = found?.items.find((c) => {
        const shown = phoneKey(c.phone);
        return shown.length >= 4 && wanted.endsWith(shown);
      });
      if (match) {
        store.setCustomer(match);
        attached = match.name;
      }

      void invalidate(QUEUE_KEY);
      const left = loaded.items.length - items.length;
      const rentals = items.filter((i) => i.mode === 'rent').length;
      toast({
        tone: 'success',
        title: `${name}’s list: ${items.length} ${items.length === 1 ? 'piece' : 'pieces'} on the counter`,
        description: [
          attached ? (attached === wishlist.customerName ? `${attached} is on file.` : `On file as ${attached}.`) : 'New customer: add them in the customer panel.',
          left > 0 ? `${left} not added (unavailable).` : '',
          rentals ? `Set the rental dates${wishlist.eventDate ? ` (event on ${formatDayLabel(wishlist.eventDate, { day: 'numeric', month: 'short' })})` : ''}.` : '',
          holding ? 'The previous sale is in Held carts.' : '',
        ]
          .filter(Boolean)
          .join(' '),
        duration: 8000,
      });
      if (pathname !== '/pos') router.push('/pos');
      return true;
    } catch (e) {
      toast({ tone: 'error', title: 'Couldn’t open the list', description: errorMessage(e) });
      return false;
    } finally {
      setBusy(null);
    }
  }

  const dialog = (
    <ConfirmDialog
      open={ask !== null}
      onOpenChange={(open) => {
        if (open || !ask) return;
        ask.resolve(false);
        setAsk(null);
      }}
      title={ask?.title ?? ''}
      description={ask?.description}
      confirmLabel={ask?.confirmLabel ?? 'Continue'}
      cancelLabel="Not now"
      confirmVariant="dark"
      onConfirm={() => {
        ask?.resolve(true);
        setAsk(null);
      }}
    />
  );

  return { run, busy, dialog };
}
