'use client';

import { useState } from 'react';
import { PauseCircle, Volume2, VolumeX } from 'lucide-react';
import { lazyComponent } from '@/components/lazy';
import { IconButton } from '@/components/ui/IconButton';
import { focusRing } from '@/components/ui/styles';
import { cn } from '@/lib/cn';
import { usePosCart, usePosCartHydrated } from '@/stores/usePosCart';

const LazyHeldCarts = lazyComponent(() => import('./HeldCartsDrawer').then((m) => m.HeldCartsDrawer));

/**
 * Top strip of the POS (P-01): scan sound and held carts. The staff name and sign-out sit next to
 * it in the shell (UserMenu). Reads the cart store, so it works on every POS page. The scanner
 * status and the kiosk queue left the bar (D-212): the queue is on the register (KioskQueue).
 */
export function PosStatusBar() {
  const hydrated = usePosCartHydrated();
  const held = usePosCart((s) => s.held.length);
  const soundOn = usePosCart((s) => s.soundOn);
  const setSoundOn = usePosCart((s) => s.setSoundOn);
  const [heldOpen, setHeldOpen] = useState(false);
  // Stays mounted after the first open, so the drawer can animate out.
  const [heldUsed, setHeldUsed] = useState(false);

  return (
    <div className="flex items-center gap-2">
      <IconButton
        label={soundOn ? 'Scan sounds on. Turn off' : 'Scan sounds off. Turn on'}
        icon={soundOn ? <Volume2 /> : <VolumeX />}
        pressed={soundOn}
        variant="ghost"
        tone="dark"
        size="md"
        onClick={() => setSoundOn(!soundOn)}
      />
      <button
        type="button"
        onClick={() => {
          setHeldUsed(true);
          setHeldOpen(true);
        }}
        onPointerEnter={() => void LazyHeldCarts.preload()}
        className={cn('flex min-h-target items-center gap-2 rounded-md px-3 text-sm font-medium text-ink-muted hover:bg-ink-raised hover:text-white', focusRing)}
      >
        <PauseCircle className="size-4" aria-hidden="true" />
        <span className="hidden xl:inline">Held carts</span>
        <span className="sr-only xl:hidden">Held carts</span>
        <span className="min-w-6 rounded-full bg-ink-raised px-1.5 text-center tabular text-white">{hydrated ? held : '–'}</span>
      </button>
      {heldUsed && <LazyHeldCarts open={heldOpen} onOpenChange={setHeldOpen} />}
    </div>
  );
}
