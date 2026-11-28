'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { Brand } from '@/components/shells/Brand';
import { Button } from '@/components/ui/Button';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { ease } from '@/lib/motion';
import { api } from '@/services';
import { useKioskWishlist } from '@/stores/useKioskWishlist';
import { kioskKeys, prefetchCatalogue } from './data';

/** Seconds each featured piece stays on screen, and the crossfade between them (D-171). */
const SLIDE_SECONDS = 7;
const FADE_SECONDS = 1.6;

/**
 * K-02: the black attract screen. A slow crossfade of featured pieces in an arch, white serif type,
 * cherry accents. Touch anywhere to begin. The catalogue's data and code load while it waits.
 */
export function AttractScreen() {
  const router = useRouter();
  const reduce = useReducedMotion();
  const online = useOnline();
  const featured = useQuery(kioskKeys.featured, () => api.kiosk.featured(), { revalidateOnFocus: false, refreshInterval: 15 * 60_000 });
  const slides = (featured.data?.items ?? []).filter((p) => p.images[0]);
  const [slide, setSlide] = useState(0);
  const current = slides.length ? slides[slide % slides.length] : undefined;

  useEffect(() => {
    // Whoever touches the screen next starts on a warm catalogue.
    prefetchCatalogue();
    router.prefetch('/kiosk/catalogue');
    void import('./Catalogue');
    // Arriving here is a fresh session (idle reset, Done), but make sure nothing from the last customer is left.
    useKioskWishlist.getState().reset();
  }, [router]);

  useEffect(() => {
    if (slides.length < 2) return;
    const id = window.setInterval(() => setSlide((s) => s + 1), SLIDE_SECONDS * 1000);
    return () => window.clearInterval(id);
  }, [slides.length]);

  const begin = () => router.push('/kiosk/catalogue');

  return (
    <main id="main" data-motion-id="kiosk-attract" className="on-dark safe-area relative flex flex-1 flex-col overflow-hidden bg-ink text-white">
      {/* The whole screen is the way in; the visible button is the same action for keyboards and screen readers. */}
      <button type="button" tabIndex={-1} aria-hidden="true" onClick={begin} className="absolute inset-0 z-0 cursor-default" />

      <div className="pointer-events-none relative flex flex-1 flex-col gap-10 px-6 py-8 md:px-16 md:py-14 lg:flex-row lg:items-center lg:gap-16">
        <div className="flex flex-col justify-between gap-10 lg:h-full lg:w-1/2">
          <Brand size="lg" />
          <section aria-labelledby="k02-title" className="flex flex-col gap-8">
            <span aria-hidden="true" className="h-px w-20 bg-primary-on-dark" />
            <h1 id="k02-title" className="font-display text-display-xl font-normal">
              Find the gown, <span className="italic text-primary-on-dark">then the moment.</span>
            </h1>
            <p className="max-w-md text-xl text-ink-muted">Browse the collection, keep a wishlist, and share it with our team when you’re ready.</p>
          </section>
          <div className="pointer-events-auto relative z-10 hidden lg:block">
            <Button size="xl" rightIcon={<ArrowRight className="size-5" />} onClick={begin}>
              Touch to begin
            </Button>
          </div>
        </div>

        <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 lg:max-w-none lg:w-1/2">
          {/* An arch, like a boutique mirror. */}
          <div className="relative aspect-[3/4] w-full max-w-[26rem] overflow-hidden rounded-t-full border border-white/20 bg-ink-raised">
            <AnimatePresence initial={false}>
              {current && (
                <motion.div
                  key={current.id}
                  className="absolute inset-0"
                  initial={{ opacity: 0, scale: reduce ? 1 : 1.04 }}
                  animate={{ opacity: 1, scale: 1, transition: { opacity: { duration: FADE_SECONDS, ease: ease.inOut }, scale: { duration: SLIDE_SECONDS + FADE_SECONDS, ease: 'linear' } } }}
                  exit={{ opacity: 0, transition: { duration: FADE_SECONDS, ease: ease.inOut } }}
                >
                  <Image
                    src={current.images[0]!.url}
                    alt={current.images[0]!.alt}
                    fill
                    sizes="(min-width: 1024px) 26rem, 90vw"
                    priority={slide === 0}
                    {...(current.images[0]!.placeholder ? { placeholder: 'blur' as const, blurDataURL: current.images[0]!.placeholder } : {})}
                    className="object-cover"
                  />
                </motion.div>
              )}
            </AnimatePresence>
            {!current && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Brand size="xl" className="text-ink-muted" />
              </div>
            )}
          </div>
          <AnimatePresence mode="wait" initial={false}>
            {current && (
              <motion.p key={current.id} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: FADE_SECONDS } }} exit={{ opacity: 0, transition: { duration: 0.4 } }} className="font-display text-2xl italic text-ink-muted">
                {current.name}
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="pointer-events-none relative flex flex-col items-center gap-3 px-6 pb-10 lg:hidden">
        <div className="pointer-events-auto relative z-10">
          <Button size="xl" rightIcon={<ArrowRight className="size-5" />} onClick={begin}>
            Touch to begin
          </Button>
        </div>
      </div>

      {!online && (
        <p role="status" className="relative px-6 pb-6 text-center text-base text-ink-muted md:px-16">
          We’re offline for a moment. You can still browse what’s been loaded, or ask our team.
        </p>
      )}
    </main>
  );
}
