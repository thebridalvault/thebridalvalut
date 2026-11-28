'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { Clock, Heart } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { useNow } from '@/hooks/useNow';
import { formatInstant } from '@/lib/day';
import { duration, ease, fadeUp, spring, stagger } from '@/lib/motion';
import { useKioskWishlist, useKioskWishlistHydrated } from '@/stores/useKioskWishlist';
import { WISHLIST_CODE_PATTERN } from '@/lib/kiosk-constants';
import { useKiosk } from './KioskSession';
import { QrCode } from './QrCode';

/** The success mark: a circle, then the check drawn into it. Drawn already under reduced motion (pathLength isn't a transform, so MotionProvider leaves it alone). */
function DrawnCheck() {
  const reduce = useReducedMotion();
  const undrawn = reduce ? false : { pathLength: 0 };
  return (
    <motion.svg viewBox="0 0 64 64" className="size-20 text-success" aria-hidden="true" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring.bouncy}>
      <motion.circle cx="32" cy="32" r="29" fill="none" stroke="currentColor" strokeWidth="3" initial={undrawn} animate={{ pathLength: 1 }} transition={{ duration: duration.base, ease: ease.out }} />
      <motion.path d="M19 33l9 9 18-19" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" initial={undrawn} animate={{ pathLength: 1 }} transition={{ duration: duration.base, delay: duration.base, ease: ease.out }} />
    </motion.svg>
  );
}

/**
 * K-06: the code and QR to show staff. The list has already left the device (it's empty now);
 * only the code stays until "Done" or the idle reset. The QR is `TBV-WL:<code>` (D-134), which the
 * POS scan field opens directly.
 */
export function Handoff({ code: raw }: { code: string }) {
  const router = useRouter();
  const { settings, resetSession } = useKiosk();
  const hydrated = useKioskWishlistHydrated();
  const sent = useKioskWishlist((s) => s.sent);
  const now = useNow();
  const code = raw.toUpperCase();

  if (!WISHLIST_CODE_PATTERN.test(code)) {
    return (
      <EmptyState
        size="comfortable"
        icon={<Heart />}
        title="This code isn’t one of ours"
        description="Make a wishlist from the catalogue, then send it to our team."
        action={<Button size="xl" onClick={() => router.replace('/kiosk/catalogue')}>Browse the collection</Button>}
      />
    );
  }

  // After a reload the code comes from the address; the expiry and count only from this session.
  const known = hydrated && sent?.code === code ? sent : null;
  const expired = known && now !== null ? Date.parse(known.expiresAt) < now : false;
  const until = known && settings ? formatInstant(known.expiresAt, { weekday: 'long', hour: 'numeric', minute: '2-digit' }, settings.locale, settings.timezone) : null;

  return (
    <motion.section variants={stagger} initial="hidden" animate="show" aria-labelledby="k06-title" className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-10 py-6 text-center lg:flex-row lg:gap-16 lg:text-left">
      <div className="flex flex-col items-center gap-6 lg:flex-1 lg:items-start">
        <DrawnCheck />
        <motion.div variants={fadeUp} className="flex flex-col gap-3">
          <h1 id="k06-title" className="font-display text-display-lg font-medium text-fg">
            {expired ? 'This code has expired' : 'Your wishlist is with us'}
          </h1>
          <p className="max-w-lg text-xl text-fg-secondary">
            {expired
              ? 'Ask our team to help you, or make a new wishlist.'
              : `Your ${known ? `${known.count} ${known.count === 1 ? 'piece is' : 'pieces are'}` : 'list is'} already on our team’s screen. Just tell them your name at the counter. If they ask, this is your code.`}
          </p>
        </motion.div>
        <motion.p variants={fadeUp} className="flex gap-2">
          {/* Spelt out for screen readers; the boxes are for the eye. */}
          <span className="sr-only">Your code: {code.split('').join(' ')}</span>
          {code.split('').map((c, i) => (
            <span key={i} aria-hidden="true" className="flex h-20 w-14 items-center justify-center rounded-md border-2 border-ink text-5xl font-semibold tabular text-fg md:h-24 md:w-16 md:text-6xl">
              {c}
            </span>
          ))}
        </motion.p>
        {until && !expired && (
          <motion.p variants={fadeUp} className="flex items-center gap-2 text-base text-fg-secondary">
            <Clock className="size-5" aria-hidden="true" /> Valid until {until}
          </motion.p>
        )}
        <motion.div variants={fadeUp} className="flex w-full flex-col gap-3 pt-2 sm:w-auto sm:flex-row">
          <Button variant="dark" size="xl" onClick={resetSession}>
            Done
          </Button>
          <Button variant="outline" size="xl" onClick={() => router.push('/kiosk/catalogue')}>
            Keep browsing
          </Button>
        </motion.div>
      </div>

      <motion.div variants={fadeUp} className="flex flex-col items-center gap-3">
        <QrCode value={`TBV-WL:${code}`} label={`QR code for wishlist ${code}`} className="size-56 rounded-lg border border-line p-2 md:size-64" />
        <p className="text-base text-fg-secondary">Or let our team scan this</p>
      </motion.div>

    </motion.section>
  );
}
