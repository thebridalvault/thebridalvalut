'use client';

import { useEffect, useState } from 'react';
import { motion, useAnimationControls } from 'framer-motion';
import { PauseCircle, ScanBarcode, Volume2, VolumeX } from 'lucide-react';
import { lazyComponent } from '@/components/lazy';
import { IconButton } from '@/components/ui/IconButton';
import { focusRing } from '@/components/ui/styles';
import { cn } from '@/lib/cn';
import { duration } from '@/lib/motion';
import { usePosCart, usePosCartHydrated, usePosScanner } from '@/stores/usePosCart';
import { KioskQueueButton } from './KioskQueueButton';

const LazyHeldCarts = lazyComponent(() => import('./HeldCartsDrawer').then((m) => m.HeldCartsDrawer));

const STATE_TEXT = { ready: 'Scanner ready', paused: 'Scanner paused', off: '' } as const;

/**
 * Top strip of the POS (P-01): scanner status, scan sound, the kiosk queue (D-186), held carts. The staff name and
 * sign-out sit next to it in the shell (UserMenu). Reads the cart store, so it works on every POS page.
 */
export function PosStatusBar() {
  const hydrated = usePosCartHydrated();
  const held = usePosCart((s) => s.held.length);
  const soundOn = usePosCart((s) => s.soundOn);
  const setSoundOn = usePosCart((s) => s.setSoundOn);
  const state = usePosScanner((s) => s.state);
  const lastScan = usePosScanner((s) => s.lastScan);
  const [heldOpen, setHeldOpen] = useState(false);
  // Stays mounted after the first open, so the drawer can animate out.
  const [heldUsed, setHeldUsed] = useState(false);
  const flash = useAnimationControls();

  // A short opacity pulse on each scan (no transform, so it's the same with reduced motion).
  useEffect(() => {
    if (lastScan) void flash.start({ opacity: [0.35, 1], transition: { duration: duration.base } });
  }, [lastScan, flash]);

  return (
    <div className="flex items-center gap-2">
      {state !== 'off' && (
        <motion.span
          animate={flash}
          role="status"
          className={cn('hidden items-center gap-2 rounded-md px-2.5 py-1.5 text-sm font-medium sm:inline-flex', state === 'ready' ? 'bg-ink-raised text-white' : 'text-ink-muted')}
          title={state === 'paused' ? 'A dialog or another text field has focus. Close it or press Esc to scan.' : 'Scan a tag at any time'}
        >
          {state === 'ready' ? <ScanBarcode className="size-4" aria-hidden="true" /> : <PauseCircle className="size-4" aria-hidden="true" />}
          {STATE_TEXT[state]}
          {lastScan && state === 'ready' && <span className="sr-only">. Last scan {lastScan.tone === 'success' ? 'added' : 'failed'}.</span>}
        </motion.span>
      )}
      <IconButton
        label={soundOn ? 'Scan sounds on. Turn off' : 'Scan sounds off. Turn on'}
        icon={soundOn ? <Volume2 /> : <VolumeX />}
        pressed={soundOn}
        variant="ghost"
        tone="dark"
        size="md"
        onClick={() => setSoundOn(!soundOn)}
      />
      <KioskQueueButton />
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
        <span className="hidden lg:inline">Held carts</span>
        <span className="sr-only lg:hidden">Held carts</span>
        <span className="min-w-6 rounded-full bg-ink-raised px-1.5 text-center tabular text-white">{hydrated ? held : '–'}</span>
      </button>
      {heldUsed && <LazyHeldCarts open={heldOpen} onOpenChange={setHeldOpen} />}
    </div>
  );
}
