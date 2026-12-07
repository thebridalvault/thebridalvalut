import 'server-only';
import type { Types } from 'mongoose';
import type { NotificationType } from '@/lib/notifications/constants';
import { Notification } from '@/models/Notification';
import { emailDocumentFallback, sendBookingConfirmation, sendCancellationEmail, sendReminderEmail, type FallbackOutcome } from '../notifications';
import type { StoredSettings } from '../settings';

/*
 * Settings › WhatsApp › "Email when WhatsApp can't be used" (off by default, docs/whatsapp/plan.md
 * §5): when a message ends failed or skipped (no consent, no number, WhatsApp off), the matching
 * email goes once, keyed `fallback:<notificationId>`, to a customer who has an email on file.
 */

export interface FallbackRow {
  _id: Types.ObjectId;
  type: NotificationType;
  dedupeKey: string;
  bookingId?: unknown;
  orderId?: unknown;
  paymentId?: unknown;
}

async function send(n: FallbackRow): Promise<FallbackOutcome> {
  const key = `fallback:${String(n._id)}`;
  const bookingId = n.bookingId ? String(n.bookingId) : '';
  switch (n.type) {
    case 'rental_bill':
      return sendBookingConfirmation(bookingId, key);
    case 'booking_cancelled':
      return sendCancellationEmail(bookingId, key);
    case 'pickup_reminder':
      return sendReminderEmail('pickup-reminder', bookingId, key);
    case 'return_reminder':
      return sendReminderEmail('return-reminder', bookingId, key);
    case 'overdue_reminder':
      return sendReminderEmail('overdue-notice', bookingId, key);
    case 'sale_bill':
      return emailDocumentFallback(String(n.orderId), { format: 'a4', document: 'default' }, key);
    case 'payment_received':
    case 'return_completed':
      return emailDocumentFallback(String(n.orderId), { format: 'a4', document: 'invoice', bookingId }, key);
  }
}

export async function emailFallback(n: FallbackRow, s: StoredSettings): Promise<void> {
  if (!s.whatsapp.emailFallback) return;
  const outcome = await send(n);
  const status = outcome === 'no_address' ? 'no_email' : outcome === 'failed' ? 'failed' : 'sent';
  await Notification.updateOne({ _id: n._id }, { $set: { emailFallback: { status, at: new Date() } } });
}
