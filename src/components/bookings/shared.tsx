'use client';

import { AlertTriangle, CheckCircle2, CircleDashed, Clock } from 'lucide-react';
import { StoreMoney } from '@/components/settings/StoreProvider';
import { Badge } from '@/components/ui/Badge';
import { useApiError } from '@/hooks/useApiError';
import { invalidate, setQueryData, useQuery } from '@/hooks/useQuery';
import type { ActionContext } from '@/lib/booking-actions';
import type { IsoDay } from '@/lib/day';
import { api, isApiError, type BookingDetailResponse, type BookingDTO, type BookingSummary } from '@/services';

/* Pieces shared by the bookings list, the booking page and its action dialogs (Phase 7). */

export const bookingKey = (id: string) => `booking:${id}`;

/** The register's settings subset (D-127): payment methods, late fee rule, pickup rules. Readable by Staff. */
export function usePosSettings() {
  return useQuery('pos:settings', () => api.settings.getPos(), { revalidateOnFocus: false });
}

/**
 * After any booking action: put the fresh booking in the cache and refresh everything that
 * shows it (lists, tab counts, the calendar, the dashboard, availability, the customer page).
 */
export function afterBookingChange(res: BookingDetailResponse) {
  void setQueryData(bookingKey(res.booking.id), res);
  for (const prefix of ['bookings', 'booking-counts', 'calendar', 'bookings-range', 'dashboard', 'recent-bookings', 'availability', `customer:${res.booking.customer.id}`, 'customers', 'products', `wa:booking:${res.booking.id}`]) void invalidate(prefix);
}

/**
 * For the action dialogs' catch blocks: a 409 (the booking moved on in another tab or till,
 * INVALID_TRANSITION, a racing payment) also gets the shared toast with Reload (D-372); the
 * dialog keeps showing its own inline message.
 */
export function useConflictReload() {
  const report = useApiError();
  return (e: unknown) => {
    // BOOKING_CONFLICT is shown by the dialog itself, with the fresh dates.
    if (isApiError(e) && e.isConflict && e.code !== 'BOOKING_CONFLICT') report(e, { reloadPrefix: 'booking' });
  };
}

const minDay = (days: IsoDay[]) => days.reduce((m, d) => (d < m ? d : m));
const maxDay = (days: IsoDay[]) => days.reduce((m, d) => (d > m ? d : m));

/** Lines still out (or all of them before pickup). */
export const openLines = (b: BookingDTO) => {
  const open = b.lines.map((line, index) => ({ line, index })).filter(({ line }) => !line.returnedAt);
  return open.length ? open : b.lines.map((line, index) => ({ line, index }));
};

export function bookingDates(b: BookingDTO) {
  return {
    start: minDay(b.lines.map((l) => l.startDate)),
    end: maxDay(openLines(b).map(({ line }) => line.endDate)),
    blockedUntil: maxDay(b.lines.map((l) => l.blockedUntil)),
  };
}

/** Everything bookingActionState() needs, from the detail response. */
export function actionContext(res: BookingDetailResponse, extra: Pick<ActionContext, 'role' | 'today' | 'online' | 'earlyPickupDays'>): ActionContext {
  const b = res.booking;
  const { start, end, blockedUntil } = bookingDates(b);
  return { ...extra, status: b.status, startDate: start, endDate: end, blockedUntil, balanceDue: b.balanceDue, refundable: b.paid, depositHeld: b.depositHeld };
}

/** Payment state with an icon and words, never colour alone. */
export function PaymentStatus({ booking, size = 'md' }: { booking: Pick<BookingDTO, 'balanceDue' | 'paid' | 'status'> | Pick<BookingSummary, 'balanceDue' | 'status'>; size?: 'sm' | 'md' }) {
  if (booking.status === 'cancelled') return null;
  if (booking.balanceDue <= 0)
    return (
      <Badge tone="success" size={size} icon={<CheckCircle2 />}>
        Paid
      </Badge>
    );
  const paid = 'paid' in booking ? booking.paid : undefined;
  return (
    <Badge tone="warning" size={size} icon={paid === 0 ? <CircleDashed /> : <AlertTriangle />}>
      {paid === 0 ? 'Unpaid' : 'Balance due'} <StoreMoney amount={booking.balanceDue} />
    </Badge>
  );
}

export function OverdueBadge({ days, size = 'md' }: { days?: number; size?: 'sm' | 'md' }) {
  if (!days) return null;
  return (
    <Badge tone="danger" size={size} icon={<Clock />}>
      {days} {days === 1 ? 'day' : 'days'} late
    </Badge>
  );
}
