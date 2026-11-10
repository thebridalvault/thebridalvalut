/*
 * Booking statuses as UI constants. `reserved`, `picked_up`, `returned` come from the
 * Project Context; `completed` and `cancelled` from booking-state-machine.md; `draft`
 * from colour-system.md (D-36). Labels follow colour-system.md ("In cleaning" = returned).
 * Re-check against src/lib/constants.ts once the Phase 1 code lands.
 */
export const BOOKING_STATUSES = ['draft', 'reserved', 'picked_up', 'returned', 'completed', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BLOCKING_STATUSES: readonly BookingStatus[] = ['reserved', 'picked_up', 'returned'];

export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  draft: 'Draft',
  reserved: 'Reserved',
  picked_up: 'Picked up',
  returned: 'In cleaning',
  completed: 'Completed',
  cancelled: 'Cancelled',
};
