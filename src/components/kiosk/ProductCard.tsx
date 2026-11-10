'use client';

import { memo } from 'react';
import { motion, type Variants } from 'framer-motion';
import { ProductImage } from '@/components/ui/ProductImage';
import { focusRing } from '@/components/ui/styles';
import { cn } from '@/lib/cn';
import { cardHover, imageZoom } from '@/lib/motion';
import type { KioskProductDTO } from '@/services';
import { modeLabel, priceLines } from './data';
import { CardHeart } from './HeartButton';
import { useKiosk } from './KioskSession';

/* A press on a touch screen gets the same image zoom as a mouse hover (presets unchanged). */
const imageZoomOnPress: Variants = { ...imageZoom, tap: imageZoom.hover! };

export interface ProductCardProps {
  product: KioskProductDTO;
  /** Above the fold on first load: fetch the photo eagerly. */
  priority?: boolean;
  onOpen: (product: KioskProductDTO) => void;
  /** Press started: a good moment to fetch the detail's code (intent). */
  onIntent?: () => void;
}

/** K-03 card: large photo, name, prices, heart. The whole card opens the product. */
export const ProductCard = memo(function ProductCard({ product, priority, onOpen, onIntent }: ProductCardProps) {
  const { money } = useKiosk();
  const image = product.images[0];
  const prices = priceLines(product);
  return (
    // content-visibility lets the browser skip off-screen cards on a long list. Only the card under
    // the finger or pointer animates its shadow; the rest keep a static one.
    <motion.div
      variants={cardHover}
      initial="rest"
      whileHover="hover"
      whileTap="tap"
      className="relative rounded-lg [contain-intrinsic-size:auto_32rem] [content-visibility:auto]"
    >
      <button
        type="button"
        onPointerDown={onIntent}
        onClick={() => onOpen(product)}
        className={cn('flex w-full flex-col overflow-hidden rounded-lg bg-surface text-left', focusRing)}
      >
        <span className="block overflow-hidden">
          <motion.span variants={imageZoomOnPress} className="block">
            <ProductImage
              src={image?.url}
              alt=""
              blurDataURL={image?.placeholder}
              priority={priority}
              sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, 50vw"
              emptyLabel="Photo coming soon"
            />
          </motion.span>
        </span>
        {/* The visible text is the button's name (label in name, WCAG 2.5.3). */}
        <span className="flex flex-col gap-1.5 p-4 pr-5">
          <span className="text-xs font-medium uppercase tracking-eyebrow text-fg-subtle">
            {product.categoryName} · {modeLabel(product)}
          </span>
          <span className="font-display text-2xl font-medium leading-tight text-fg">{product.name}</span>
          {prices.length > 0 && (
            <span className="flex flex-wrap gap-x-4 gap-y-0.5 text-base tabular text-fg-secondary">
              {prices.map((l) => (
                <span key={l.label}>
                  {l.label} <span className="font-semibold text-fg">{money(l.amount)}</span>
                  {l.unit && <span className="text-sm"> {l.unit}</span>}
                </span>
              ))}
            </span>
          )}
        </span>
      </button>
      <CardHeart product={product} className="absolute right-3 top-3" />
    </motion.div>
  );
});
