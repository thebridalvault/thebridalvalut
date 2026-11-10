'use client';

import { useRef, useState, type PointerEvent } from 'react';
import { motion } from 'framer-motion';
import { lazyComponent } from '@/components/lazy';
import { focusRing } from '@/components/ui/styles';
import { cn } from '@/lib/cn';
import { duration } from '@/lib/motion';

const StaffDialogs = lazyComponent(() => import('./StaffDialogs').then((m) => m.StaffDialogs));

/** D-170: press and hold the top-left corner this long to ask for the PIN. */
const HOLD_MS = 2000;
/** A finger that drifts further than this is scrolling, not holding. */
const SLOP_PX = 12;

export type StaffStage = 'closed' | 'pin' | 'menu';

/**
 * The hidden way out of kiosk mode (K-02 to K-06). An unmarked 80px area over the wordmark in the
 * top-left corner that customers won't find by tapping: a quick tap does nothing, a two-second hold
 * opens the PIN pad. It sits at the top of the page (not fixed), so it scrolls away with the header
 * and never covers the sticky search bar. A keyboard (staff only) reaches it by Tab, then Enter.
 */
export function StaffExit({ onLeave }: { onLeave: () => void }) {
  const [stage, setStage] = useState<StaffStage>('closed');
  // Mounted from the first use on, so the dialogs can animate out when they close.
  const [used, setUsed] = useState(false);
  const ask = () => {
    setUsed(true);
    setStage('pin');
  };
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const origin = useRef<{ x: number; y: number } | null>(null);

  function begin(e: PointerEvent) {
    origin.current = { x: e.clientX, y: e.clientY };
    setHolding(true);
    void StaffDialogs.preload();
    timer.current = window.setTimeout(() => {
      setHolding(false);
      ask();
    }, HOLD_MS);
  }

  function cancel() {
    window.clearTimeout(timer.current);
    origin.current = null;
    setHolding(false);
  }

  function move(e: PointerEvent) {
    const o = origin.current;
    if (o && Math.hypot(e.clientX - o.x, e.clientY - o.y) > SLOP_PX) cancel();
  }

  return (
    <>
      <button
        type="button"
        aria-label="Staff: press and hold to leave kiosk mode"
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        // detail 0 = keyboard activation; a tap does nothing.
        onClick={(e) => e.detail === 0 && ask()}
        className={cn('absolute left-0 top-0 z-nav flex size-20 items-center justify-center rounded-br-lg bg-transparent', focusRing)}
      >
        {holding && (
          // Feedback only after a deliberate hold, so a stray tap shows nothing.
          <motion.svg viewBox="0 0 40 40" className="size-10 -rotate-90" aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6, duration: duration.fast }}>
            <circle cx="20" cy="20" r="16" fill="none" strokeWidth="3" className="stroke-fg-subtle opacity-30" />
            <motion.circle cx="20" cy="20" r="16" fill="none" strokeWidth="3" strokeLinecap="round" className="stroke-fg-subtle" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: HOLD_MS / 1000, ease: 'linear' }} />
          </motion.svg>
        )}
      </button>
      {used && <StaffDialogs stage={stage} onStageChange={setStage} onLeave={onLeave} />}
    </>
  );
}
