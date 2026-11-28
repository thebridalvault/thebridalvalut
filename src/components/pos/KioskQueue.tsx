'use client';

import { useState } from 'react';
import { lazyComponent } from '@/components/lazy';
import { useQuery } from '@/hooks/useQuery';
import { api } from '@/services';
import { QUEUE_KEY, QUEUE_REFRESH_MS, useKioskQueueDrawer } from './queue-state';

const LazyQueue = lazyComponent(() => import('./KioskQueueDrawer').then((m) => m.KioskQueueDrawer));

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** Lists waiting at the kiosk (D-186), refreshed every 10 s; null until the first answer. */
export function useKioskQueueCount(): number | null {
  const { data } = useQuery(QUEUE_KEY, () => api.wishlists.queue(), { refreshInterval: QUEUE_REFRESH_MS });
  return data ? data.items.length : null;
}

/**
 * The kiosk queue on the register (D-186, D-212): the drawer F9 and the "Kiosk lists" button open,
 * and a polite announcement when a new list arrives. Nothing moves focus, so scanning is never
 * interrupted. (It left the top bar: the count shows on the register's Kiosk lists button.)
 */
export function KioskQueue() {
  const { data } = useQuery(QUEUE_KEY, () => api.wishlists.queue(), { refreshInterval: QUEUE_REFRESH_MS });
  const open = useKioskQueueDrawer((s) => s.open);
  const setOpen = useKioskQueueDrawer((s) => s.setOpen);
  const [used, setUsed] = useState(false);
  const items = data?.items;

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
      <span className="sr-only" aria-live="polite">
        {news}
      </span>
      {used && <LazyQueue open={open} onOpenChange={setOpen} />}
    </>
  );
}

export const preloadKioskQueue = () => LazyQueue.preload();
