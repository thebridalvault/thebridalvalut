'use client';

import Image from 'next/image';
import { ImageOff } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface ProductImageProps {
  src?: string;
  /** Describe the garment, not the file. Empty only when the image is decorative (a thumbnail next to its name). */
  alt: string;
  /**
   * Rendered width at each breakpoint, so the browser fetches the right size,
   * e.g. "(min-width: 1280px) 20vw, (min-width: 768px) 33vw, 50vw".
   */
  sizes: string;
  aspect?: 'portrait' | 'square';
  /** Above-the-fold hero image: load eagerly. */
  priority?: boolean;
  /** D-168: tiny data URI shown blurred while the photo loads (kiosk). */
  blurDataURL?: string;
  /** Placeholder text when there's no image. */
  emptyLabel?: string;
  className?: string;
  imgClassName?: string;
}

/**
 * Product photo through next/image. The box reserves its aspect ratio before the image
 * arrives (no layout shift); `sizes` picks the srcset entry. blob:, data: and .svg sources
 * are served as-is (next/image skips optimisation for them).
 */
export function ProductImage({ src, alt, sizes, aspect = 'portrait', priority, blurDataURL, emptyLabel = 'No photo', className, imgClassName }: ProductImageProps) {
  return (
    <div className={cn('relative overflow-hidden bg-surface-muted', aspect === 'portrait' ? 'aspect-[3/4]' : 'aspect-square', className)}>
      {src ? (
        <Image
          src={src}
          alt={alt}
          fill
          sizes={sizes}
          priority={priority}
          draggable={false}
          {...(blurDataURL ? { placeholder: 'blur' as const, blurDataURL } : {})}
          className={cn('select-none object-cover', imgClassName)}
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-fg-subtle">
          <ImageOff className="size-6" aria-hidden="true" />
          {emptyLabel && <span className="text-xs">{emptyLabel}</span>}
        </div>
      )}
    </div>
  );
}
