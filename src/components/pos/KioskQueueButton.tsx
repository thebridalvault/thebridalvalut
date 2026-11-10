'use client';

import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ListChecks } from 'lucide-react';
import { lazyComponent } from '@/components/lazy';
import { focusRing } from '@/components/ui/styles';
import { useQuery } from '@/hooks/useQuery';
import { cn } from '@/lib/cn';
import { heartPop } from '@/lib/motion';
import { api } from '@/services';
import { QUEUE_KEY, QUEUE_REFRESH_MS, useKioskQueueDrawer } from './queue-state';

const LazyQueue = lazyComponent(() => import('./KioskQueueDrawer').then((m) => m.KioskQueueDrawer));

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * Status-bar button for the kiosk queue (D-186): how many lists are waiting, refreshed every 10 s.
 * A new list pops the count and is announced; nothing moves focus, so scanning is never interrupted.
 */
export function KioskQueueButton() {
  const { data } = useQuery(QUEUE_KEY, () => api.wishlists.queue(), { refreshInterval: QUEUE_REFRESH_MS });
  const open = useKioskQueueDrawer((s) => s.open);
  const setOpen = useKioskQueueDrawer((s) => s.setOpen);
  const [used, setUsed] = useState(false);
  const items = data?.items;
  const count = items?.length ?? 0;

  // Codes seen so far: a code that wasn't there before is a new list (adjusted during render, not in an effect).
  const [seen, setSeen] = useState<string[] | null>(null);
  const [news, setNews] = useState('');
  if (items) {
    const codes = items.map((i) => i.code);
    if (seen === null) setSeen(codes);
    else if (codes.join() !== seen.join()) {
      const fresh = items.filter((i) => !seen.includes(i.code));
      setSeen(codes);
      if (fresh.length) setNews(fresh.length === 1 ? `New kiosk list from ${firstName(fresh[0]!.customerName)}.` : `${fresh.length} new kiosk lists.`);
    }
  }

  if (open && !used) setUsed(true);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        onPointerEnter={() => void LazyQueue.preload()}
        className={cn('flex min-h-target items-center gap-2 rounded-md px-3 text-sm font-medium text-ink-muted hover:bg-ink-raised hover:text-white', count > 0 && 'text-white', focusRing)}
      >
        <ListChecks className="size-4" aria-hidden="true" />
        <span className="hidden lg:inline">Kiosk lists</span>
        <span className="sr-only lg:hidden">Kiosk lists</span>
        <span className={cn('relative min-w-6 overflow-hidden rounded-full px-1.5 text-center tabular', count > 0 ? 'bg-white font-semibold text-fg' : 'bg-ink-raised text-white')}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={count} variants={heartPop} initial="rest" animate="tap" className="inline-block">
              {items ? count : '–'}
            </motion.span>
          </AnimatePresence>
        </span>
        <span className="sr-only"> waiting (F9)</span>
      </button>
      <span className="sr-only" aria-live="polite">
        {news}
      </span>
      {used && <LazyQueue open={open} onOpenChange={setOpen} />}
    </>
  );
}
