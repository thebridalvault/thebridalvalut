'use client';

import { lazyComponent } from '@/components/lazy';

/* The calendar view, split from the list (D-94); preloaded when its switch is hovered. */
export const BookingsCalendar = lazyComponent(() => import('./BookingsCalendar').then((m) => m.BookingsCalendar));
