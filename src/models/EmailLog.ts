import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { defineModel, ref } from './_shared';

/*
 * Every email sent (D-200). The recipient is stored hashed, never in the clear.
 * Emails that must go once (the scheduled reminders, the booking confirmation) carry a
 * `dedupeKey` such as `pickup-reminder:<bookingId>`: the sender inserts the row as `queued`
 * BEFORE calling the provider, and the unique index lets exactly one caller win, so parallel or
 * repeated cron runs never send twice (D-339). A failed send is retried by a later run, up to
 * MAX_EMAIL_ATTEMPTS.
 */
export const SCHEDULED_EMAIL_KINDS = ['pickup-reminder', 'return-reminder', 'overdue-notice', 'thank-you'] as const;
export const MAX_EMAIL_ATTEMPTS = 3;

const emailLogSchema = new Schema({
  kind: { type: String, required: true },
  dedupeKey: { type: String, maxlength: 120 },
  bookingId: ref('Booking'),
  orderId: ref('Order'),
  userId: ref('User'),
  toHash: { type: String, required: true },
  sentAt: { type: Date, required: true },
  providerId: String,
  status: { type: String, enum: ['queued', 'sent', 'failed'], required: true },
  attempts: { type: Number, default: 1 },
  error: { type: String, maxlength: 300 },
});
emailLogSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
emailLogSchema.index({ sentAt: -1 });
emailLogSchema.index({ bookingId: 1, kind: 1 });

export type EmailLogDoc = InferSchemaType<typeof emailLogSchema>;
export const EmailLog = defineModel('EmailLog', emailLogSchema);
