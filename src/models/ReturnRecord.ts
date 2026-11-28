import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { RETURN_CONDITIONS } from '@/lib/booking-constants';
import { appendOnly, dayRequired, defineModel, moneyRequired, ref } from './_shared';

/* One per returned booking line (G6, D-146). Append-only. */
const returnRecordSchema = new Schema({
  bookingId: { ...ref('Booking'), required: true },
  lineIndex: { type: Number, required: true, min: 0 },
  returnDate: dayRequired,
  returnedAt: { type: Date, required: true },
  condition: { type: String, enum: RETURN_CONDITIONS, required: true },
  damageNotes: { type: String, maxlength: 500 },
  photoKeys: { type: [String], default: [] },
  lateDays: { type: Number, required: true, min: 0 },
  lateFee: moneyRequired,
  lateFeeOverride: { type: new Schema({ amount: moneyRequired, reason: String, by: ref('User') }, { _id: false }), default: undefined },
  damageCharge: moneyRequired,
  depositRefunded: moneyRequired,
  processedBy: { ...ref('User'), required: true },
});
appendOnly(returnRecordSchema, 'ReturnRecord');
returnRecordSchema.index({ bookingId: 1, lineIndex: 1 }, { unique: true });

export type ReturnRecordDoc = InferSchemaType<typeof returnRecordSchema>;
export const ReturnRecord = defineModel('ReturnRecord', returnRecordSchema);
