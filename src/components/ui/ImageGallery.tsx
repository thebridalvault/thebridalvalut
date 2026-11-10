'use client';

import { useState, type KeyboardEvent } from 'react';
import Image from 'next/image';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import { ChevronLeft, ChevronRight, ImageOff } from 'lucide-react';
import { cn } from '@/lib/cn';
import { imageZoom, overlay } from '@/lib/motion';
import { IconButton } from './IconButton';
import { focusRing } from './styles';

export interface GalleryImage {
  src: string;
  /** Describe the garment, not the file: "Ivory lace mermaid gown, back view". */
  alt: string;
}

export interface ImageGalleryProps {
  images: GalleryImage[];
  /** Accessible name for the gallery, usually the product name. */
  label: string;
  aspect?: 'portrait' | 'square';
  /** `kiosk` = 56px controls and larger thumbnails. */
  size?: 'compact' | 'kiosk';
  /** Rendered width of the main image for next/image (D-102), e.g. "(min-width: 1024px) 40vw, 100vw". */
  sizes?: string;
  /** Load the first image eagerly (above the fold). */
  priority?: boolean;
  className?: string;
}

const SWIPE_PX = 60;

export function ImageGallery({ images, label, aspect = 'portrait', size = 'compact', sizes = '(min-width: 1024px) 40vw, 100vw', priority, className }: ImageGalleryProps) {
  const [index, setIndex] = useState(0);
  const count = images.length;
  const current = images[index];
  const go = (i: number) => setIndex((i + count) % count);

  if (!current) {
    return (
      <div className={cn('flex flex-col items-center justify-center gap-2 rounded-lg bg-surface-muted text-fg-subtle', aspect === 'portrait' ? 'aspect-[3/4]' : 'aspect-square', className)}>
        <ImageOff className="size-8" aria-hidden="true" />
        <p className="text-sm">No photos yet</p>
      </div>
    );
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
  }

  function onDragEnd(_: unknown, info: PanInfo) {
    if (info.offset.x < -SWIPE_PX) go(index + 1);
    else if (info.offset.x > SWIPE_PX) go(index - 1);
  }

  const control = size === 'kiosk' ? 'xl' : 'md';

  return (
    <section aria-roledescription="carousel" aria-label={label} className={cn('flex flex-col gap-3', className)}>
      <div
        tabIndex={0}
        onKeyDown={onKeyDown}
        aria-label={`${label}: image ${index + 1} of ${count}. Use arrow keys to browse.`}
        className={cn('relative overflow-hidden rounded-lg bg-surface-muted', aspect === 'portrait' ? 'aspect-[3/4]' : 'aspect-square', focusRing)}
      >
        <AnimatePresence initial={false} mode="popLayout">
          <motion.div
            key={current.src}
            variants={overlay}
            initial="hidden"
            animate="show"
            exit="exit"
            drag={count > 1 ? 'x' : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.2}
            onDragEnd={onDragEnd}
            className="absolute inset-0 touch-pan-y"
          >
            <motion.div variants={imageZoom} initial="rest" whileHover="hover" className="relative size-full">
              <Image src={current.src} alt={current.alt} fill sizes={sizes} priority={index === 0 && priority} draggable={false} className="select-none object-cover" />
            </motion.div>
          </motion.div>
        </AnimatePresence>

        {count > 1 && (
          <>
            <IconButton label="Previous image" icon={<ChevronLeft />} variant="outline" size={control} onClick={() => go(index - 1)} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full" />
            <IconButton label="Next image" icon={<ChevronRight />} variant="outline" size={control} onClick={() => go(index + 1)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full" />
            <p className="sr-only" aria-live="polite">
              Image {index + 1} of {count}
            </p>
          </>
        )}
      </div>

      {count > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Choose image">
          {images.map((img, i) => (
            <li key={img.src} className="shrink-0">
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show image ${i + 1} of ${count}`}
                aria-current={i === index ? 'true' : undefined}
                className={cn(
                  'block overflow-hidden rounded-md border-2 transition-colors duration-fast',
                  size === 'kiosk' ? 'h-24 w-[4.5rem]' : 'h-16 w-12',
                  i === index ? 'border-ink' : 'border-transparent opacity-70 hover:opacity-100',
                  focusRing
                )}
              >
                <span className="relative block size-full">
                  <Image src={img.src} alt="" fill sizes={size === 'kiosk' ? '72px' : '48px'} className="object-cover" draggable={false} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
