import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { ALL_PAYMENT_KINDS, PAYMENT_DIRECTIONS } from '@/lib/constants';
import { appendOnly, defineModel, ref } from './_shared';

/* Append-only (D-19). `amount` is always positive; `direction` says which way it went. */
const paymentSchema = new Schema({
  orderId: { ...ref('Order'), required: true },
  bookingId: ref('Booking'),
  kind: { type: String, enum: ALL_PAYMENT_KINDS, required: true },
  direction: { type: String, enum: PAYMENT_DIRECTIONS, required: true },
  amount: { type: Number, required: true, min: 1, validate: { validator: Number.isInteger, message: 'Money must be whole minor units.' } },
  /** One of StoreSettings.paymentMethods, or "Deposit offset" (server only, D-151). */
  method: { type: String, required: true },
  reference: { type: String, maxlength: 80 },
  note: { type: String, maxlength: 300 },
  takenBy: { ...ref('User'), required: true },
  at: { type: Date, required: true },
  receiptId: ref('Receipt'),
});
appendOnly(paymentSchema, 'Payment');
paymentSchema.index({ orderId: 1, at: 1 });
paymentSchema.index({ bookingId: 1, at: 1 });
paymentSchema.index({ at: -1 });
paymentSchema.index({ takenBy: 1, at: -1 });

export type PaymentDoc = InferSchemaType<typeof paymentSchema>;
export const Payment = defineModel('Payment', paymentSchema);
