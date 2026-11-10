'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Heart } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { heartPop } from '@/lib/motion';
import { useKioskWishlist, useKioskWishlistHydrated } from '@/stores/useKioskWishlist';
import { useKiosk } from './KioskSession';

/** Header button on every browsing screen: opens the wishlist drawer (K-05) and shows how many items it holds. */
export function WishlistButton() {
  const { openWishlist } = useKiosk();
  const hydrated = useKioskWishlistHydrated();
  const count = useKioskWishlist((s) => s.items.length);
  const n = hydrated ? count : 0;
  return (
    <Button
      variant="outline"
      size="xl"
      onClick={openWishlist}
      leftIcon={<Heart className={n ? 'size-6 fill-primary text-primary group-hover:fill-white group-hover:text-white' : 'size-6'} />}
    >
      Wishlist
      <span className="relative inline-flex min-w-8 justify-center overflow-hidden rounded-full bg-ink px-2 py-0.5 text-base font-semibold tabular text-white group-hover:bg-white group-hover:text-fg">
        {/* The count pops each time it changes. */}
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={n} variants={heartPop} initial="rest" animate="tap" className="inline-block">
            {n}
          </motion.span>
        </AnimatePresence>
      </span>
      {/* Read as "Wishlist 2 items"; the visible "Wishlist 2" stays inside the name. */}
      <span className="sr-only">{n === 1 ? ' item' : ' items'}</span>
    </Button>
  );
}
