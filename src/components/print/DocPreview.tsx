'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * Shows a true-size document (A4 or 80 mm, D-199) scaled down to fit its container, never up.
 * `onMeasure` reports the unscaled height in CSS px, which the 80 mm @page needs.
 */
export function DocPreview({ children, onMeasure, className }: { children: ReactNode; onMeasure?: (heightPx: number) => void; className?: string }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ scale: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const measure = () => {
      const scale = Math.min(1, o.clientWidth / Math.max(1, i.offsetWidth));
      setFit((prev) => (prev && prev.scale === scale && prev.height === i.offsetHeight * scale ? prev : { scale, height: i.offsetHeight * scale }));
      onMeasure?.(i.offsetHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(o);
    ro.observe(i);
    return () => ro.disconnect();
  }, [onMeasure]);

  const scale = fit?.scale ?? 1;
  return (
    <div ref={outer} className={cn('w-full overflow-hidden', className)} style={fit ? { height: fit.height } : undefined}>
      <div
        ref={inner}
        className={cn('w-max shadow-md', scale === 1 && 'mx-auto')}
        style={scale < 1 ? { transform: `scale(${scale})`, transformOrigin: 'top left' } : undefined}
      >
        {children}
      </div>
    </div>
  );
}
