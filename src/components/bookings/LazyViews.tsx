'use client';

import { lazyComponent } from '@/components/lazy';

/* The calendar and timeline views, split from the list (D-94); preloaded when their switch is hovered. */
export const BookingsCalendar = lazyComponent(() => import('./BookingsCalendar').then((m) => m.BookingsCalendar));
export const BookingsTimeline = lazyComponent(() => import('./BookingsTimeline').then((m) => m.BookingsTimeline));
