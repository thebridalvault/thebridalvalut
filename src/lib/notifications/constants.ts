/*
 * Customer WhatsApp notifications (docs/whatsapp/plan.md): the kinds of message, the outbox
 * statuses and the words staff see for them. Client-safe; the model and the worker read these too.
 */

export const NOTIFICATION_TYPES = [
  'rental_bill',
  'sale_bill',
  'pickup_reminder',
  'return_reminder',
  'overdue_reminder',
  'payment_received',
  'return_completed',
  'booking_cancelled',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_STATUSES = [
  'queued',
  'sending',
  'sent',
  'delivered',
  'read',
  'failed',
  'skipped_no_consent',
  'skipped_no_phone',
  'skipped_not_allowed',
  'skipped_disabled',
  'cancelled',
] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/** Nothing more will happen to these (a webhook can still move sent → delivered → read). */
export const FINAL_STATUSES: readonly NotificationStatus[] = ['failed', 'skipped_no_consent', 'skipped_no_phone', 'skipped_not_allowed', 'skipped_disabled', 'cancelled', 'read'];
/** Reached the customer's phone or on its way: a resend asks for confirmation. */
export const ACCEPTED_STATUSES: readonly NotificationStatus[] = ['sent', 'delivered', 'read'];

export const NOTIFICATION_TYPE_LABEL: Record<NotificationType, string> = {
  rental_bill: 'Rental bill',
  sale_bill: 'Sale bill',
  pickup_reminder: 'Pickup reminder',
  return_reminder: 'Return reminder',
  overdue_reminder: 'Overdue reminder',
  payment_received: 'Payment received',
  return_completed: 'Return completed',
  booking_cancelled: 'Booking cancelled',
};

export const NOTIFICATION_STATUS_LABEL: Record<NotificationStatus, string> = {
  queued: 'Queued',
  sending: 'Sending',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Failed',
  skipped_no_consent: 'Not sent: no WhatsApp consent',
  skipped_no_phone: 'Not sent: no valid number',
  skipped_not_allowed: 'Not sent: test mode',
  skipped_disabled: 'Not sent: WhatsApp is off',
  cancelled: 'Cancelled',
};

export const CONSENT_SOURCES = ['pos', 'admin', 'kiosk'] as const;
export type ConsentSource = (typeof CONSENT_SOURCES)[number];
export const OPT_OUT_REASONS = ['customer_stop', 'staff', 'unreachable'] as const;
export type OptOutReason = (typeof OPT_OUT_REASONS)[number];

/** Template language codes checked against Meta's supported-languages page (2026-12-04); add more only after checking it. */
export const WHATSAPP_LANGUAGES = ['en', 'en_US', 'en_GB', 'hi', 'ml', 'ta'] as const;
export type WhatsAppLanguage = (typeof WHATSAPP_LANGUAGES)[number];
export const WHATSAPP_LANGUAGE_LABEL: Record<WhatsAppLanguage, string> = {
  en: 'English',
  en_US: 'English (US)',
  en_GB: 'English (UK)',
  hi: 'Hindi',
  ml: 'Malayalam',
  ta: 'Tamil',
};

/** The consent sentence staff read out or the customer ticks (WhatsApp policy: name the business, say it's an opt-in). */
export const consentText = (storeName: string) => `Send my bill, payment receipts and rental reminders from ${storeName} on WhatsApp. Reply STOP to stop.`;
