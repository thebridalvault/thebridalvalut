import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { appendOnly, defineModel, moneyRequired, ref } from './_shared';

/* One per action that takes money in on a booking (D-192). */
const receiptSchema = new Schema({
  number: { type: String, required: true },
  bookingId: { ...ref('Booking'), required: true },
  orderId: { ...ref('Order'), required: true },
  paymentIds: { type: [ref('Payment')], default: [] },
  total: moneyRequired,
  at: { type: Date, required: true },
  takenBy: { ...ref('User'), required: true },
});
appendOnly(receiptSchema, 'Receipt');
receiptSchema.index({ number: 1 }, { unique: true });
receiptSchema.index({ bookingId: 1, at: 1 });

export type ReceiptDoc = InferSchemaType<typeof receiptSchema>;
export const Receipt = defineModel('Receipt', receiptSchema);
