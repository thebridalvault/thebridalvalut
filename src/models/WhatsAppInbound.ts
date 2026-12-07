import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { defineModel, ref } from './_shared';

/*
 * Messages customers send to the business number (docs/whatsapp/plan.md §8). Meta retries a
 * webhook for up to 7 days, so `waMessageId` is unique and a repeat inserts nothing. The text is
 * encrypted like the customer's other personal data (context `customer:<id>:reply`); a reply from
 * a number we don't know keeps no text at all. Staff see "customer replied" on the booking.
 */
const whatsAppInboundSchema = new Schema(
  {
    waMessageId: { type: String, required: true },
    customerId: ref('Customer'),
    bookingId: ref('Booking'),
    /** The message this replies to, when the customer used WhatsApp's reply. */
    notificationId: ref('Notification'),
    type: { type: String, required: true, maxlength: 30 },
    textEnc: String,
    /** The text was an opt-out word: the customer was opted out. */
    optOut: { type: Boolean, default: false },
    receivedAt: { type: Date, required: true },
    seenAt: Date,
    seenBy: ref('User'),
  },
  { versionKey: false }
);

/** Replies are kept a year; the booking history keeps what mattered. */
export const INBOUND_RETENTION_DAYS = 365;
whatsAppInboundSchema.index({ waMessageId: 1 }, { unique: true });
whatsAppInboundSchema.index({ bookingId: 1, receivedAt: -1 });
whatsAppInboundSchema.index({ customerId: 1, receivedAt: -1 });
whatsAppInboundSchema.index({ receivedAt: 1 }, { expireAfterSeconds: INBOUND_RETENTION_DAYS * 86_400 });

export type WhatsAppInboundDoc = InferSchemaType<typeof whatsAppInboundSchema>;
export const WhatsAppInbound = defineModel('WhatsAppInbound', whatsAppInboundSchema);
