import type { BookingStatus } from './booking-status';
import { addDays, type IsoDay } from './day';

/*
 * Which booking actions are allowed right now, and why not (booking-state-machine.md §3).
 * One pure function, so the detail screen's buttons, their "why disabled" text and the route
 * handlers agree. The handlers still re-check everything (the UI is never the guard).
 */

export const BOOKING_ACTIONS = ['pickup', 'return', 'complete', 'extend', 'cancel', 'notes', 'payment', 'refund'] as const;
export type BookingAction = (typeof BOOKING_ACTIONS)[number];

export interface ActionContext {
  status: BookingStatus;
  role: 'admin' | 'staff';
  /** Store-local today. */
  today: IsoDay;
  /** Earliest line start. */
  startDate: IsoDay;
  /** Latest line end among lines still out (or all lines before pickup). */
  endDate: IsoDay;
  /** Latest blockedUntil, for "mark cleaned" (ends the cleaning early when after today). */
  blockedUntil: IsoDay;
  earlyPickupDays: number;
  balanceDue: number;
  /** Money that could be refunded: rental and fees paid minus refunds, and the deposit held. */
  refundable: number;
  depositHeld: number;
  online: boolean;
}

export interface ActionState {
  allowed: boolean;
  /** Why it's not allowed (shown on the disabled button). */
  reason?: string;
}

const no = (reason: string): ActionState => ({ allowed: false, reason });
const yes: ActionState = { allowed: true };

const STATUS_WORD: Record<BookingStatus, string> = {
  draft: 'a draft',
  reserved: 'reserved',
  picked_up: 'out with the customer',
  returned: 'back and in cleaning',
  completed: 'completed',
  cancelled: 'cancelled',
};

/** The earliest day a pickup may happen (T4, OQ-20). */
export const earliestPickup = (startDate: IsoDay, earlyPickupDays: number) => addDays(startDate, -earlyPickupDays);

/** E11: why a booking action is disabled offline (the action buttons and each dialog's confirm). */
export const OFFLINE_REASON = 'You’re offline. This needs a connection.';

export function bookingActionState(action: BookingAction, c: ActionContext, fmtDay: (d: IsoDay) => string = (d) => d): ActionState {
  // E11: every action saves on the server.
  if (!c.online) return no(OFFLINE_REASON);

  switch (action) {
    case 'pickup': {
      if (c.status !== 'reserved') return no(`This booking is ${STATUS_WORD[c.status]}, so there’s nothing to pick up.`);
      const earliest = earliestPickup(c.startDate, c.earlyPickupDays);
      if (c.today < earliest) return no(`Pickup opens on ${fmtDay(earliest)}. Change the dates first for an earlier pickup.`);
      return yes;
    }
    case 'return':
      if (c.status !== 'picked_up') return no(c.status === 'reserved' ? 'Nothing is out yet. Mark it picked up first.' : `This booking is ${STATUS_WORD[c.status]}.`);
      return yes;
    case 'complete':
      if (c.status !== 'returned') return no(c.status === 'picked_up' ? 'Mark the items returned first.' : `Only bookings in cleaning can be marked cleaned. This one is ${STATUS_WORD[c.status]}.`);
      return yes;
    case 'extend':
      if (c.status !== 'reserved' && c.status !== 'picked_up') return no(`Only reserved or picked-up bookings can be extended. This one is ${STATUS_WORD[c.status]}.`);
      return yes;
    case 'cancel':
      if (c.status === 'picked_up') return no('The items are out with the customer. Process the return instead.');
      if (c.status !== 'reserved') return no(`Only reserved bookings can be cancelled. This one is ${STATUS_WORD[c.status]}.`);
      // D-302 (B5, supersedes D-144's Staff rule): cancelling is an Admin action.
      if (c.role === 'staff') return no('Only an admin can cancel a booking.');
      return yes;
    case 'notes':
      return yes;
    case 'payment':
      if (c.status === 'cancelled') return no('This booking is cancelled.');
      if (c.balanceDue <= 0) return no('Nothing is due on this booking.');
      return yes;
    case 'refund':
      if (c.role !== 'admin') return no('Only an admin can refund outside a return or a cancellation.');
      if (c.refundable <= 0 && c.depositHeld <= 0) return no('Nothing has been paid that could be refunded.');
      return yes;
  }
}

/** True when marking cleaned now frees cleaning days early (T7: audited, needs a reason, D-149). */
export const completesEarly = (c: Pick<ActionContext, 'today' | 'blockedUntil'>) => c.blockedUntil > c.today;
