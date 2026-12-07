import 'server-only';
import { computeBookingTotals, computeOrderTotals, formatDate, formatMoney, quotedLateFeePerDay, type BillingSettings } from '@/lib/billing';
import { DEPOSIT_OFFSET_METHOD } from '@/lib/booking-constants';
import type { NotificationType } from '@/lib/notifications/constants';
import { summariseItems, type MessageValues } from '@/lib/notifications/templates';
import type { BookingDetailResponse, BookingDTO, OrderDTO } from '@/services/types';
import { bookingDetail, orderDto, orderPayments } from '../booking-views';
import type { DocumentRequest } from '../documents';
import type { StoredSettings } from '../settings';
import { dayOfKey } from './outbox';

/*
 * What a message says, worked out when it is sent (docs/whatsapp/plan.md §5): every amount comes
 * from src/lib/billing.ts over the same records the PDF is drawn from, so the message, the bill,
 * the POS and the return screen agree. Also decides when a message no longer makes sense (a return
 * reminder for a booking already back, a pickup reminder whose pickup day moved): `stale`. A
 * resend (key `resend:…`) skips the day check: staff asked for it as things are now.
 */

export interface NotificationRow {
  _id: unknown;
  type: NotificationType;
  dedupeKey: string;
  bookingId?: unknown;
  orderId?: unknown;
  paymentId?: unknown;
  receiptId?: unknown;
  document?: 'default' | 'invoice';
}

export interface BuiltMessage {
  values: Partial<MessageValues>;
  /** The amounts as numbers (minor units) for the booking timeline. */
  amounts: Record<string, number>;
  customerId?: string;
  /** The PDF header: which order's document, and how to ask for it. */
  document?: { orderId: string; req: DocumentRequest; filenamePrefix: string };
}

export type Built = { ok: true; message: BuiltMessage } | { ok: false; stale: string };

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const minDay = (days: string[]) => days.reduce((m, d) => (d < m ? d : m));
const maxDay = (days: string[]) => days.reduce((m, d) => (d > m ? d : m));

/** Settings in the shape billing.ts reads. */
const billing = (s: StoredSettings): BillingSettings => ({ currency: s.currency, currencyMinorDigits: s.currencyMinorDigits, locale: s.locale, timezone: s.timezone, rental: s.rental });

export const supportPhoneOf = (s: StoredSettings) => s.whatsapp.supportPhone || s.phone || s.storeName;

export async function buildMessage(n: NotificationRow, s: StoredSettings, now = new Date()): Promise<Built> {
  const money = (minor: number) => formatMoney(minor, billing(s));
  const day = (d: string) => formatDate(d, billing(s));

  if (n.type === 'sale_bill') {
    const orderId = String(n.orderId);
    const [order, payments] = await Promise.all([orderDto(orderId), orderPayments(orderId)]);
    if (order.status === 'void') return { ok: false, stale: 'The order was voided.' };
    const t = computeOrderTotals(order, payments);
    return {
      ok: true,
      message: {
        customerId: order.customer?.id,
        values: { customerName: firstName(order.customer?.name ?? 'there'), reference: order.number, total: money(t.charges), paid: money(t.paid) },
        amounts: { total: t.charges, paid: t.paid, balanceDue: t.balanceDue },
        document: { orderId, req: { format: 'a4', document: 'default' }, filenamePrefix: 'Invoice' },
      },
    };
  }

  const detail: BookingDetailResponse = await bookingDetail(String(n.bookingId));
  const b: BookingDTO = detail.booking;
  const order: OrderDTO | undefined = n.type === 'rental_bill' || n.type === 'return_completed' ? await orderDto(b.orderId) : undefined;
  const totals = (asOf = now, payments = detail.payments) => computeBookingTotals({ booking: b, payments, returns: detail.returns, order, settings: billing(s), asOf });
  const base = { customerName: firstName(b.customer.name), reference: b.bookingNumber, items: summariseItems(b.lines.map((l) => (l.qty > 1 ? `${l.name} ×${l.qty}` : l.name))) };
  const customerId = b.customer.id;

  switch (n.type) {
    case 'rental_bill': {
      if (b.status === 'cancelled') return { ok: false, stale: 'The booking was cancelled.' };
      const t = totals();
      const perDay = quotedLateFeePerDay(b.lines, s.rental.lateFee);
      return {
        ok: true,
        message: {
          customerId,
          values: {
            ...base,
            pickupDate: day(minDay(b.lines.map((l) => l.startDate))),
            returnDate: day(maxDay(b.lines.map((l) => l.endDate))),
            total: money(t.total),
            paid: money(t.paid),
            balanceDue: money(t.balanceDue),
            deposit: money(t.depositDue),
            lateFeePerDay: money(perDay),
          },
          amounts: { total: t.total, paid: t.paid, balanceDue: t.balanceDue, deposit: t.depositDue, lateFeePerDay: perDay },
          // The full rental invoice (every line, payment and the deposit); a booking slip while nothing is paid (D-192).
          document: { orderId: b.orderId, req: { format: 'a4', document: 'invoice', bookingId: b.id }, filenamePrefix: 'Invoice' },
        },
      };
    }

    case 'pickup_reminder': {
      if (b.status !== 'reserved') return { ok: false, stale: 'The booking is no longer waiting for pickup.' };
      const pickup = minDay(b.lines.map((l) => l.startDate));
      if (n.dedupeKey.startsWith('pickup:') && pickup !== dayOfKey(n.dedupeKey)) return { ok: false, stale: 'The pickup day changed.' };
      const t = totals();
      return { ok: true, message: { customerId, values: { ...base, pickupDate: day(pickup), balanceDue: money(t.balanceDue) }, amounts: { balanceDue: t.balanceDue } } };
    }

    case 'return_reminder': {
      const t = totals();
      if (b.status !== 'picked_up' || !t.dueDate) return { ok: false, stale: 'The items are already back.' };
      if (n.dedupeKey.startsWith('return:') && t.dueDate !== dayOfKey(n.dedupeKey)) return { ok: false, stale: 'The return day changed.' };
      const open = b.lines.filter((l) => !l.returnedAt);
      const perDay = quotedLateFeePerDay(open, s.rental.lateFee);
      const deposit = t.depositHeld || t.depositDue;
      return {
        ok: true,
        message: {
          customerId,
          values: { ...base, returnDate: day(t.dueDate), balanceDue: money(t.balanceDue), lateFeePerDay: money(perDay), deposit: money(deposit) },
          amounts: { balanceDue: t.balanceDue, lateFeePerDay: perDay, deposit },
        },
      };
    }

    case 'overdue_reminder': {
      const t = totals();
      if (b.status !== 'picked_up' || !t.dueDate || t.lateDays < 1) return { ok: false, stale: 'The items are back or not late.' };
      return {
        ok: true,
        message: {
          customerId,
          values: {
            ...base,
            returnDate: day(t.dueDate),
            daysLate: String(t.lateDays),
            lateFeePerDay: money(t.lateFeePerDay),
            lateFeesSoFar: money(t.lateFeesAccrued),
            totalDueNow: money(t.totalDueNow),
            supportPhone: supportPhoneOf(s),
          },
          amounts: { daysLate: t.lateDays, lateFeePerDay: t.lateFeePerDay, lateFeesSoFar: t.lateFeesAccrued, balanceDue: t.balanceDue, totalDueNow: t.totalDueNow },
        },
      };
    }

    case 'payment_received': {
      const p = detail.payments.find((x) => x.id === String(n.paymentId));
      if (!p) return { ok: false, stale: 'The payment isn’t on this booking.' };
      // Everything taken on the same receipt (rent and deposit at pickup) is one message.
      const together = detail.payments.filter((x) => x.direction === 'in' && (p.receiptNumber ? x.receiptNumber === p.receiptNumber : x.id === p.id));
      const amount = together.reduce((n2, x) => n2 + x.amount, 0);
      // The balance right after this payment, so two quick payments each say what they left.
      const t = totals(now, detail.payments.filter((x) => x.at <= p.at));
      return {
        ok: true,
        message: {
          customerId,
          values: { ...base, amount: money(amount), paidOn: day(p.at), balanceDue: money(t.balanceDue) },
          amounts: { amount, balanceDue: t.balanceDue },
        },
      };
    }

    case 'return_completed': {
      if (b.status !== 'returned' && b.status !== 'completed') return { ok: false, stale: 'Not every item is back yet.' };
      const t = totals();
      return {
        ok: true,
        message: {
          customerId,
          values: { ...base, lateFees: money(t.lateFeesCharged), damageCharges: money(t.damageCharges), depositRefunded: money(t.depositRefunded), finalBalance: money(t.balanceDue) },
          amounts: { lateFees: t.lateFeesCharged, damageCharges: t.damageCharges, depositRefunded: t.depositRefunded, finalBalance: t.balanceDue },
          document: { orderId: b.orderId, req: { format: 'a4', document: 'invoice', bookingId: b.id }, filenamePrefix: 'Final-bill' },
        },
      };
    }

    case 'booking_cancelled': {
      if (b.status !== 'cancelled') return { ok: false, stale: 'The booking isn’t cancelled.' };
      // Money given back with the cancellation: cash refunds and deposit refunds (not deposit offsets).
      const since = b.cancellation ? Date.parse(b.cancellation.at) - 10_000 : Infinity;
      const refund = detail.payments.filter((p) => p.direction === 'out' && p.method !== DEPOSIT_OFFSET_METHOD && Date.parse(p.at) >= since).reduce((n2, p) => n2 + p.amount, 0);
      return { ok: true, message: { customerId, values: { ...base, refund: money(refund), supportPhone: supportPhoneOf(s) }, amounts: { refund } } };
    }

    default:
      return { ok: false, stale: `Unknown message type ${String(n.type)}.` };
  }
}
