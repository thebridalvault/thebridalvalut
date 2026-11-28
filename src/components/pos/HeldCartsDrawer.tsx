'use client';

import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { PauseCircle, Play, Trash2 } from 'lucide-react';
import { useSession } from '@/components/auth/SessionProvider';
import { useStore } from '@/components/settings/StoreProvider';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Drawer } from '@/components/ui/Drawer';
import { EmptyState } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/Toast';
import { usePosCart, type HeldCart } from '@/stores/usePosCart';

const label = (h: HeldCart) => h.customer?.name ?? (h.wishlist?.customerName ? `${h.wishlist.customerName} (kiosk list)` : 'Walk-in customer');

/**
 * Held carts on this terminal (D-138). Holding parks the cart without reserving anything: the
 * items stay free for other customers until checkout (E1). Resuming swaps with the current cart.
 */
export function HeldCartsDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  // Store locale and timezone, like every other time on the POS (not the browser's).
  const { instant } = useStore();
  const held = usePosCart((s) => s.held);
  const current = usePosCart((s) => s.lines.length);
  const hold = usePosCart((s) => s.hold);
  const resume = usePosCart((s) => s.resume);
  const discard = usePosCart((s) => s.discardHeld);
  const { session } = useSession();
  const { toast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const [discarding, setDiscarding] = useState<HeldCart | null>(null);
  const by = session?.user.name ?? 'Staff';

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        title="Held carts"
        description="Parked carts don’t reserve stock. Availability is checked again when you resume."
        footer={
          <Button
            variant="dark"
            leftIcon={<PauseCircle className="size-4" />}
            disabled={!current}
            disabledReason="The current cart is empty"
            onClick={() => {
              const h = hold(by);
              if (h) toast({ tone: 'success', title: `Cart held for ${label(h)}`, duration: 3000 });
            }}
          >
            Hold the current cart
          </Button>
        }
      >
        {held.length === 0 ? (
          <EmptyState icon={<PauseCircle />} title="No held carts" description="Hold a cart (F7) to serve someone else, then resume it here." />
        ) : (
          <ul className="flex flex-col gap-2">
            {held.map((h) => {
              const items = h.lines.reduce((n, l) => n + l.qty, 0);
              return (
                <li key={h.id} className="flex flex-col gap-2 rounded-lg border border-line p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-semibold text-fg">{label(h)}</p>
                    <p className="text-xs text-fg-subtle tabular">{instant(h.heldAt)}</p>
                  </div>
                  <p className="text-sm text-fg-secondary">
                    {items} {items === 1 ? 'item' : 'items'}: {h.lines.slice(0, 3).map((l) => l.product.name).join(', ')}
                    {h.lines.length > 3 ? ` and ${h.lines.length - 3} more` : ''}
                  </p>
                  <p className="text-xs text-fg-subtle">Held by {h.heldBy}</p>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="dark"
                      leftIcon={<Play className="size-4" />}
                      onClick={() => {
                        resume(h.id, by);
                        onOpenChange(false);
                        toast({ tone: 'success', title: `Resumed ${label(h)}’s cart`, description: current ? 'The cart you had open is now held.' : undefined, duration: 3000 });
                        if (pathname !== '/pos') router.push('/pos');
                      }}
                    >
                      Resume
                    </Button>
                    <Button size="sm" variant="ghost" leftIcon={<Trash2 className="size-4" />} onClick={() => setDiscarding(h)}>
                      Discard
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Drawer>
      <ConfirmDialog
        open={discarding !== null}
        onOpenChange={(o) => !o && setDiscarding(null)}
        title="Discard this held cart?"
        description={discarding ? `${label(discarding)}’s ${discarding.lines.length} ${discarding.lines.length === 1 ? 'line' : 'lines'} will be removed. Nothing was reserved, so no booking changes.` : ''}
        confirmLabel="Discard cart"
        destructive
        onConfirm={() => {
          if (discarding) discard(discarding.id);
          setDiscarding(null);
        }}
      />
    </>
  );
}
