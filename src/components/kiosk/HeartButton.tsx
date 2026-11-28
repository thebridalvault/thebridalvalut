'use client';

import { useState } from 'react';
import { motion, useAnimationControls } from 'framer-motion';
import { Heart } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { focusRing } from '@/components/ui/styles';
import { cn } from '@/lib/cn';
import { heartPop, spring } from '@/lib/motion';
import type { KioskProductDTO } from '@/services';
import { needsModeChoice, useIsWished, useKioskWishlist } from '@/stores/useKioskWishlist';
import { WISHLIST_MAX_ITEMS, type WishMode } from '@/lib/kiosk-constants';
import { priceLines } from './data';
import { useKiosk } from './KioskSession';

export const MODE_WORD: Record<WishMode, string> = { rent: 'to rent', sale: 'to buy' };

/** Adds (in a mode) or removes, pops the heart on add and says what happened. */
function useToggle(product: KioskProductDTO) {
  const { announce } = useKiosk();
  const on = useIsWished(product.id);
  const mode = useKioskWishlist((s) => s.items.find((i) => i.product.id === product.id)?.mode);
  const toggle = useKioskWishlist((s) => s.toggle);
  const full = useKioskWishlist((s) => s.items.length >= WISHLIST_MAX_ITEMS);
  const pop = useAnimationControls();
  const onToggle = (chosen?: WishMode) => {
    if (!on && full) return announce(`Your wishlist is full. It holds up to ${WISHLIST_MAX_ITEMS} items.`);
    const added = toggle(product, chosen);
    if (added) void pop.start('tap');
    announce(added ? `${product.name} added to your wishlist${chosen ? `, ${MODE_WORD[chosen]}` : ''}.` : `${product.name} removed from your wishlist.`);
  };
  return { on, mode, full, pop, onToggle };
}

function HeartIcon({ on, pop, className }: { on: boolean; pop: ReturnType<typeof useAnimationControls>; className?: string }) {
  return (
    <motion.span variants={heartPop} initial="rest" animate={pop} className="inline-flex">
      <Heart className={cn(className, on ? 'fill-primary text-primary' : 'fill-transparent')} aria-hidden="true" />
    </motion.span>
  );
}

/** "Rent ₹45,000" or just "Rent" when the store hides prices. */
function useModeLabel(product: KioskProductDTO) {
  const { money } = useKiosk();
  const prices = priceLines(product);
  return (mode: WishMode) => {
    const line = prices.find((l) => l.label === (mode === 'rent' ? 'Rent' : 'Buy'));
    const word = mode === 'rent' ? 'Rent' : 'Buy';
    return line ? `${word} · ${money(line.amount)}${line.unit ? ` ${line.unit}` : ''}` : word;
  };
}

/** D-185: a piece offered both ways asks how the customer wants it before it joins the list. */
function ModeChooser({ product, open, onOpenChange, onChoose }: { product: KioskProductDTO; open: boolean; onOpenChange: (o: boolean) => void; onChoose: (m: WishMode) => void }) {
  const label = useModeLabel(product);
  return (
    <Modal open={open} onOpenChange={onOpenChange} size="sm" title="Rent or buy?" description={`How would you like the ${product.name}? You can change it in your wishlist.`}>
      <div className="flex flex-col gap-3 pb-4">
        {(['rent', 'sale'] as const).map((m) => (
          <Button key={m} variant={m === 'rent' ? 'primary' : 'dark'} size="xl" fullWidth onClick={() => onChoose(m)}>
            {label(m)}
          </Button>
        ))}
      </div>
    </Modal>
  );
}

/** The round heart on a catalogue card (56px). */
export function CardHeart({ product, className }: { product: KioskProductDTO; className?: string }) {
  const { on, full, pop, onToggle } = useToggle(product);
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <motion.button
        type="button"
        aria-pressed={on}
        aria-label={on ? `Remove ${product.name} from your wishlist` : `Add ${product.name} to your wishlist`}
        title={!on && full ? `Your wishlist holds up to ${WISHLIST_MAX_ITEMS} items` : undefined}
        onClick={(e) => {
          e.stopPropagation();
          if (!on && !full && needsModeChoice(product)) setChoosing(true);
          else onToggle();
        }}
        // The card opens on press; a press on the heart must not.
        onPointerDown={(e) => e.stopPropagation()}
        whileTap={{ scale: 0.9 }}
        transition={spring.snappy}
        className={cn('flex size-14 items-center justify-center rounded-full bg-surface text-fg shadow-md', focusRing, className)}
      >
        <HeartIcon on={on} pop={pop} className="size-6" />
      </motion.button>
      {needsModeChoice(product) && (
        <ModeChooser
          product={product}
          open={choosing}
          onOpenChange={setChoosing}
          onChoose={(m) => {
            setChoosing(false);
            onToggle(m);
          }}
        />
      )}
    </>
  );
}

/** "Add to wishlist" on the product detail: two choices for a piece offered both ways (D-185). */
export function WishButton({ product }: { product: KioskProductDTO }) {
  const { on, mode, full, pop, onToggle } = useToggle(product);
  const setMode = useKioskWishlist((s) => s.setMode);
  const label = useModeLabel(product);
  const both = needsModeChoice(product);

  if (on) {
    return (
      <div className="flex flex-col gap-2">
        <Button variant="outline" size="xl" fullWidth aria-pressed leftIcon={<HeartIcon on pop={pop} className="size-6 group-hover:fill-white group-hover:text-white" />} onClick={() => onToggle()}>
          In your wishlist{mode ? `, ${MODE_WORD[mode]}` : ''}
        </Button>
        {both && mode && (
          <Button variant="ghost" size="xl" onClick={() => setMode(product.id, mode === 'rent' ? 'sale' : 'rent')} className="self-start">
            {mode === 'rent' ? 'I’d rather buy it' : 'I’d rather rent it'}
          </Button>
        )}
      </div>
    );
  }
  if (both) {
    return (
      <div className="flex flex-col gap-3 sm:flex-row" role="group" aria-label="Add to wishlist">
        {(['rent', 'sale'] as const).map((m) => (
          <Button
            key={m}
            variant={m === 'rent' ? 'primary' : 'dark'}
            size="xl"
            className="flex-1"
            disabled={full}
            disabledReason={`Your wishlist holds up to ${WISHLIST_MAX_ITEMS} items.`}
            leftIcon={<HeartIcon on={false} pop={pop} className="size-6" />}
            onClick={() => onToggle(m)}
          >
            {label(m)}
          </Button>
        ))}
      </div>
    );
  }
  return (
    <Button
      variant="primary"
      size="xl"
      fullWidth
      disabled={full}
      disabledReason={`Your wishlist holds up to ${WISHLIST_MAX_ITEMS} items.`}
      leftIcon={<HeartIcon on={false} pop={pop} className="size-6" />}
      onClick={() => onToggle()}
    >
      Add to wishlist
    </Button>
  );
}
