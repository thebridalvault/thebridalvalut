'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { WifiOff } from 'lucide-react';
import { useOnline } from '@/hooks/useOnline';
import { overlay } from '@/lib/motion';

/** Global offline notice (booking-state-machine §7 E11). The message says what is disabled. */
export function OfflineBanner({ message }: { message: string }) {
  const online = useOnline();
  return (
    <div role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {!online && (
          <motion.div variants={overlay} initial="hidden" animate="show" exit="exit" className="flex items-center gap-2 border-b border-warning bg-warning-subtle px-4 py-2 text-sm font-medium text-warning-text">
            <WifiOff className="size-4 shrink-0" aria-hidden="true" />
            <span>
              <span className="font-semibold">You&rsquo;re offline.</span> {message}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
