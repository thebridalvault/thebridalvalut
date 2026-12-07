import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { NOTIFICATION_STATUSES, NOTIFICATION_TYPES } from '@/lib/notifications/constants';
import { defineModel, ref } from './_shared';

/*
 * The customer-message outbox (docs/whatsapp/plan.md §5). A row is written in the same transaction
 * as the booking, payment or cancellation it is about, so nothing is announced that didn't happen
 * and nothing that happened is forgotten; the worker sends it afterwards.
 *
 * Once only: `dedupeKey` is unique (bill:<orderId>, pickup:<bookingId>:<day>, payment:<paymentId>,
 * resend:<id>:<key>…), so a retried checkout, a second cron run or a double click inserts nothing.
 * A row moves queued → sending only through one atomic claim, and the provider is called only after
 * `phase` says so: a crash before the call may be retried, a crash or timeout during it may not
 * (Meta has no idempotency key), so it waits for a status webhook carrying our id instead.
 *
 * The number is never stored here, only its last four digits; the parameters are a snapshot of what
 * the customer was told (names and amounts), so the timeline shows exactly what was sent.
 */
const notificationSchema = new Schema(
  {
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    dedupeKey: { type: String, required: true, maxlength: 160 },
    bookingId: ref('Booking'),
    orderId: ref('Order'),
    paymentId: ref('Payment'),
    receiptId: ref('Receipt'),
    customerId: ref('Customer'),
    /** Which document the bill carries (src/server/documents.ts kinds). */
    document: { type: String, enum: ['default', 'invoice'] },
    templateName: String,
    language: String,
    /** Ordered template values as sent ({{1}}…), short strings only. */
    params: { type: [new Schema({ key: String, value: String }, { _id: false })], default: undefined },
    /** The same amounts in minor units, for the booking timeline. */
    amounts: { type: Schema.Types.Mixed },
    /** The PDF sent as the header, and Meta's media id for it (valid 30 days, reused by a retry). */
    filename: String,
    mediaId: String,
    mediaUploadedAt: Date,
    phoneLast4: String,
    status: { type: String, enum: NOTIFICATION_STATUSES, required: true, default: 'queued' },
    /** preparing = before the provider call (safe to retry); calling = the request may have reached Meta. */
    phase: { type: String, enum: ['preparing', 'calling'] },
    /** The send timed out: Meta may have it. Settled by a status webhook carrying our id, else failed at this time. */
    unknownOutcomeUntil: Date,
    providerMessageId: String,
    attempts: { type: Number, default: 0 },
    /** When the worker may next pick it up: the scheduled time, a retry, or the end of quiet hours. */
    nextAttemptAt: { type: Date, required: true },
    scheduledFor: { type: Date, required: true },
    lockedUntil: Date,
    lastError: { type: new Schema({ code: String, title: { type: String, maxlength: 300 } }, { _id: false }) },
    sentAt: Date,
    deliveredAt: Date,
    readAt: Date,
    failedAt: Date,
    /** From Meta's status webhook (category, pricing type, model): the monthly cost view counts billable ones. */
    pricing: { type: new Schema({ category: String, type: String, model: String, billable: Boolean }, { _id: false }) },
    /** A manual resend points at the message it repeats. */
    resendOf: ref('Notification'),
    /** Settings › WhatsApp › email fallback: the email sent instead, once. */
    emailFallback: { type: new Schema({ status: { type: String, enum: ['sent', 'failed', 'no_email'] }, at: Date }, { _id: false }) },
    /** A user for staff actions (resend, test); absent for events and reminders. */
    createdBy: ref('User'),
  },
  { timestamps: true }
);

notificationSchema.index({ dedupeKey: 1 }, { unique: true });
/** The worker's queue: due rows first. */
notificationSchema.index({ status: 1, nextAttemptAt: 1 });
notificationSchema.index({ providerMessageId: 1 }, { unique: true, partialFilterExpression: { providerMessageId: { $type: 'string' } } });
notificationSchema.index({ bookingId: 1, createdAt: -1 });
notificationSchema.index({ orderId: 1, createdAt: -1 });
notificationSchema.index({ customerId: 1, createdAt: -1 });
/** The log page (newest first, by type) and the monthly counts. */
notificationSchema.index({ createdAt: -1 });
notificationSchema.index({ type: 1, createdAt: -1 });

export type NotificationDoc = InferSchemaType<typeof notificationSchema>;
export const Notification = defineModel('Notification', notificationSchema);
