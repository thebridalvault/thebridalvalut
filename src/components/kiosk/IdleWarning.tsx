'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useCountdown } from '@/hooks/useCountdown';

/** OQ-44 / D-175: after the idle time, this long to answer "Still browsing?" before the reset. */
export const IDLE_WARNING_SECONDS = 10;

const R = 52;

function Countdown({ onTimeout }: { onTimeout: () => void }) {
  const [lock] = useState(() => ({ seconds: IDLE_WARNING_SECONDS }));
  const left = useCountdown(lock);
  useEffect(() => {
    if (left === 0) onTimeout();
  }, [left, onTimeout]);
  return (
    <div className="flex flex-col items-center gap-6 py-2">
      <div role="timer" data-motion-id="countdown" aria-label={`${left} seconds left`} className="relative size-36">
        <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden="true">
          <circle cx="60" cy="60" r={R} fill="none" strokeWidth="6" className="stroke-surface-sunken" />
          {/* The ring empties in step with the seconds. Not a transform, so it runs with reduced motion too: it carries the time left. */}
          <motion.circle
            cx="60"
            cy="60"
            r={R}
            fill="none"
            strokeWidth="6"
            strokeLinecap="round"
            className="stroke-primary"
            initial={{ pathLength: 1 }}
            animate={{ pathLength: 0 }}
            transition={{ duration: IDLE_WARNING_SECONDS, ease: 'linear' }}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-5xl font-semibold tabular text-fg" aria-hidden="true">
          {left}
        </span>
      </div>
    </div>
  );
}

export interface IdleWarningProps {
  open: boolean;
  /** Any answer except waiting: the customer is still here. */
  onStay: () => void;
  onTimeout: () => void;
}

/** K-02 idle handling (E23): "Still browsing?" with a countdown, then the session resets. */
export function IdleWarning({ open, onStay, onTimeout }: IdleWarningProps) {
  const stay = useRef<HTMLButtonElement>(null);
  return (
    <Modal
      open={open}
      onOpenAutoFocus={(e) => {
        // Focus the safe answer, so Enter keeps the session.
        e.preventDefault();
        stay.current?.focus();
      }}
      onOpenChange={(next) => !next && onStay()}
      size="sm"
      hideClose
      title="Still browsing?"
      description="To keep your choices private, we’ll clear this screen and your wishlist soon."
      footer={
        <>
          <Button variant="ghost" size="xl" onClick={onTimeout}>
            Start over
          </Button>
          <Button ref={stay} size="xl" onClick={onStay}>
            Keep browsing
          </Button>
        </>
      }
    >
      <Countdown onTimeout={onTimeout} />
    </Modal>
  );
}
