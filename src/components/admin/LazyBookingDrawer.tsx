'use client';

import { lazyComponent } from '@/components/lazy';

/*
 * The booking drawer as its own chunk. Callers render it once the first booking is
 * opened and keep it mounted after that, so its exit animation still plays (D-94).
 */
export const BookingDrawer = lazyComponent(() => import('./BookingDrawer').then((m) => m.BookingDrawer));
