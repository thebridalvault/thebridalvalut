'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import Image from 'next/image';
import { animate, motion, useMotionValue, useReducedMotion, type MotionValue } from 'framer-motion';
import { ChevronLeft, ChevronRight, ImageOff } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { focusRing } from '@/components/ui/styles';
import { cn } from '@/lib/cn';
import { spring } from '@/lib/motion';
import type { KioskImage } from '@/services';

/*
 * K-04 gallery. Swipe between photos (the track follows the finger, then springs to the photo),
 * pinch or double-tap to zoom, drag to look around a zoomed photo. Every gesture writes motion
 * values directly, so nothing re-renders while a finger moves. With reduced motion the track
 * jumps instead of springing; zoom follows the fingers either way (direct manipulation).
 */

const MAX_ZOOM = 4;
const DOUBLE_TAP_ZOOM = 2.5;
const DOUBLE_TAP_MS = 300;
/** Drag past this share of the width, or flick faster than FLICK px/ms, to change photo. */
const SWIPE_SHARE = 0.18;
const FLICK = 0.45;
const AXIS_LOCK_PX = 8;
/** Resistance when dragging past the first or last photo. */
const EDGE_RESIST = 0.35;

type Point = { x: number; y: number };
type Gesture =
  | { kind: 'swipe'; start: Point; base: number; axis: 'x' | 'y' | null; lastX: number; lastT: number; v: number }
  | { kind: 'pinch'; d0: number; s0: number; content: Point }
  | { kind: 'pan'; start: Point; pan0: Point; moved: boolean };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function KioskGallery({ images, label }: { images: KioskImage[]; label: string }) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const track = useMotionValue(0);
  const scale = useMotionValue(1);
  const panX = useMotionValue(0);
  const panY = useMotionValue(0);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const lastTap = useRef(0);
  const count = images.length;

  const box = () => {
    const r = viewport.current?.getBoundingClientRect();
    return { w: r?.width || 1, h: r?.height || 1, cx: (r?.left ?? 0) + (r?.width ?? 0) / 2, cy: (r?.top ?? 0) + (r?.height ?? 0) / 2 };
  };
  const settle = (value: MotionValue<number>, to: number) => (reduce ? value.set(to) : void animate(value, to, spring.soft));
  /** Keeps a zoomed photo's edges inside the frame. */
  const clampPan = (p: Point, s: number) => {
    const { w, h } = box();
    return { x: clamp(p.x, (-(s - 1) * w) / 2, ((s - 1) * w) / 2), y: clamp(p.y, (-(s - 1) * h) / 2, ((s - 1) * h) / 2) };
  };
  const setPan = (p: Point, s: number) => {
    const c = clampPan(p, s);
    panX.set(c.x);
    panY.set(c.y);
  };

  function zoomTo(s: number, at: Point = { x: 0, y: 0 }) {
    // Keep the point under the finger where it is: pan = at · (1 − s) for a photo at rest.
    const p = clampPan({ x: at.x * (1 - s), y: at.y * (1 - s) }, s);
    settle(scale, s);
    settle(panX, p.x);
    settle(panY, p.y);
    setZoomed(s > 1);
  }

  function resetZoomNow() {
    scale.set(1);
    panX.set(0);
    panY.set(0);
    setZoomed(false);
  }

  function go(i: number) {
    resetZoomNow();
    setIndex((i + count) % count);
  }

  // Follow the current photo: spring on a change, jump on a resize.
  useEffect(() => {
    settle(track, -index * box().w);
    const el = viewport.current;
    if (!el) return;
    const ro = new ResizeObserver(() => track.set(-index * box().w));
    ro.observe(el);
    return () => ro.disconnect();
    // settle and box only read refs and motion values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, track]);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      const { cx, cy } = box();
      const mid = { x: (pts[0]!.x + pts[1]!.x) / 2 - cx, y: (pts[0]!.y + pts[1]!.y) / 2 - cy };
      const s0 = scale.get();
      // The photo point under the fingers' midpoint, in unzoomed coordinates.
      gesture.current = { kind: 'pinch', d0: dist(pts[0]!, pts[1]!) || 1, s0, content: { x: (mid.x - panX.get()) / s0, y: (mid.y - panY.get()) / s0 } };
      track.set(-index * box().w);
    } else if (pts.length === 1) {
      const start = { x: e.clientX, y: e.clientY };
      gesture.current = scale.get() > 1 ? { kind: 'pan', start, pan0: { x: panX.get(), y: panY.get() }, moved: false } : { kind: 'swipe', start, base: -index * box().w, axis: null, lastX: e.clientX, lastT: e.timeStamp, v: 0 };
    }
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'pinch') {
      const pts = [...pointers.current.values()];
      if (pts.length < 2) return;
      const { cx, cy } = box();
      const s = clamp((g.s0 * dist(pts[0]!, pts[1]!)) / g.d0, 1, MAX_ZOOM);
      const mid = { x: (pts[0]!.x + pts[1]!.x) / 2 - cx, y: (pts[0]!.y + pts[1]!.y) / 2 - cy };
      scale.set(s);
      setPan({ x: mid.x - g.content.x * s, y: mid.y - g.content.y * s }, s);
    } else if (g.kind === 'pan') {
      if (Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) > AXIS_LOCK_PX) g.moved = true;
      setPan({ x: g.pan0.x + e.clientX - g.start.x, y: g.pan0.y + e.clientY - g.start.y }, scale.get());
    } else {
      const dx = e.clientX - g.start.x;
      const dy = e.clientY - g.start.y;
      if (!g.axis && Math.max(Math.abs(dx), Math.abs(dy)) > AXIS_LOCK_PX) g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (g.axis !== 'x' || count < 2) return;
      const atEdge = (index === 0 && dx > 0) || (index === count - 1 && dx < 0);
      track.set(g.base + (atEdge ? dx * EDGE_RESIST : dx));
      const dt = e.timeStamp - g.lastT;
      if (dt > 0) g.v = (e.clientX - g.lastX) / dt;
      g.lastX = e.clientX;
      g.lastT = e.timeStamp;
    }
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    const left = [...pointers.current.values()];
    if (!g) return;

    if (g.kind === 'pinch') {
      if (left.length === 1 && scale.get() > 1) {
        // One finger lifted: carry on as a pan with the other.
        gesture.current = { kind: 'pan', start: left[0]!, pan0: { x: panX.get(), y: panY.get() }, moved: true };
        return;
      }
      if (left.length === 0) {
        gesture.current = null;
        if (scale.get() < 1.05) zoomTo(1);
        else setZoomed(true);
      }
      return;
    }

    gesture.current = null;
    // A pan that never moved is a tap (the second tap of a double-tap on a zoomed photo).
    if (g.kind === 'pan' && g.moved) return;

    if (g.kind === 'swipe' && g.axis === 'x') {
      const { w } = box();
      const dx = g.lastX - g.start.x;
      if ((dx < -w * SWIPE_SHARE || g.v < -FLICK) && index < count - 1) setIndex(index + 1);
      else if ((dx > w * SWIPE_SHARE || g.v > FLICK) && index > 0) setIndex(index - 1);
      else settle(track, g.base);
      return;
    }
    if ((g.kind === 'pan' || g.axis === null) && e.type === 'pointerup') {
      // A tap: two in quick succession zoom in on that point, or back out.
      if (e.timeStamp - lastTap.current < DOUBLE_TAP_MS) {
        lastTap.current = 0;
        const { cx, cy } = box();
        if (scale.get() > 1) zoomTo(1);
        else zoomTo(DOUBLE_TAP_ZOOM, { x: e.clientX - cx, y: e.clientY - cy });
      } else lastTap.current = e.timeStamp;
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (count < 2) return;
    if (e.key === 'ArrowRight') go(index + 1);
    else if (e.key === 'ArrowLeft') go(index - 1);
    else return;
    e.preventDefault();
  }

  if (!count) {
    return (
      <div className="flex size-full flex-col items-center justify-center gap-3 rounded-lg bg-surface-muted text-fg-subtle">
        <ImageOff className="size-10" aria-hidden="true" />
        <p className="text-lg">Photos coming soon</p>
      </div>
    );
  }

  return (
    <section aria-roledescription="carousel" aria-label={`${label} photos`} className="flex size-full flex-col gap-3">
      <div
        ref={viewport}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        aria-label={`Photo ${index + 1} of ${count}: ${images[index]?.alt}. Pinch or double-tap to zoom.`}
        // Unzoomed, a vertical drag still scrolls the page; zoomed, every finger move is ours.
        style={{ touchAction: zoomed ? 'none' : 'pan-y' }}
        className={cn('relative min-h-0 flex-1 overflow-hidden rounded-lg bg-surface-muted', focusRing)}
      >
        <motion.div style={{ x: track }} className="flex size-full will-change-transform">
          {images.map((img, i) => (
            <div key={img.url} className="relative size-full shrink-0 overflow-hidden" aria-hidden={i !== index}>
              <motion.div style={i === index ? { scale, x: panX, y: panY } : undefined} className="relative size-full">
                <Image
                  src={img.url}
                  alt={img.alt}
                  fill
                  sizes="(min-width: 1024px) 55vw, 100vw"
                  priority={i === 0}
                  draggable={false}
                  {...(img.placeholder ? { placeholder: 'blur' as const, blurDataURL: img.placeholder } : {})}
                  className="pointer-events-none select-none object-contain"
                />
              </motion.div>
            </div>
          ))}
        </motion.div>

        {count > 1 && (
          <>
            <IconButton label="Previous photo" icon={<ChevronLeft />} variant="outline" size="xl" onClick={() => go(index - 1)} onPointerDown={(e) => e.stopPropagation()} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full" />
            <IconButton label="Next photo" icon={<ChevronRight />} variant="outline" size="xl" onClick={() => go(index + 1)} onPointerDown={(e) => e.stopPropagation()} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full" />
          </>
        )}
        <p className="sr-only" aria-live="polite">
          Photo {index + 1} of {count}
        </p>
      </div>

      {count > 1 && (
        <ul className="flex shrink-0 justify-center gap-3" aria-label="Choose a photo">
          {images.map((img, i) => (
            <li key={img.url}>
              <button
                type="button"
                onClick={() => go(i)}
                aria-label={`Show photo ${i + 1} of ${count}`}
                aria-current={i === index ? 'true' : undefined}
                className={cn('relative block h-24 w-[4.5rem] overflow-hidden rounded-md border-2 transition-opacity duration-fast', i === index ? 'border-ink' : 'border-transparent opacity-60', focusRing)}
              >
                <Image src={img.url} alt="" fill sizes="72px" className="object-cover" draggable={false} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
