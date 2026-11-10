import { addDays, daysInMonth, startOfMonth, weekdayMon, type IsoDay } from '@/lib/day';

/* Range maths for the bookings list's calendar and timeline views (kept out of their lazy chunks). */

export const BOOKING_VIEWS = ['list', 'calendar', 'timeline'] as const;
export type BookingView = (typeof BOOKING_VIEWS)[number];

export type CalendarMode = 'month' | 'week';

/** The days a calendar mode shows around `anchor` (weeks start on Monday). */
export function calendarRange(mode: CalendarMode, anchor: IsoDay) {
  if (mode === 'week') {
    const from = addDays(anchor, -weekdayMon(anchor));
    return { from, to: addDays(from, 6) };
  }
  const first = startOfMonth(anchor);
  const from = addDays(first, -weekdayMon(first));
  const last = addDays(first, daysInMonth(first) - 1);
  return { from, to: addDays(last, 6 - weekdayMon(last)) };
}

export const TIMELINE_SPANS = { '2w': 14, '6w': 42, '3m': 91 } as const;
export type TimelineSpan = keyof typeof TIMELINE_SPANS;

/** Timeline windows start a couple of days before the anchor, so today isn't on the edge. */
export const timelineFrom = (anchor: IsoDay) => addDays(anchor, -2);
