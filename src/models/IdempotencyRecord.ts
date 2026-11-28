import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { defineModel } from './_shared';

/* Replay store for money-moving POSTs (D-14): `_id` = sha256(actor, route, key). TTL 24 h. */
const idempotencyRecordSchema = new Schema(
  {
    _id: { type: String, required: true },
    requestHash: { type: String, required: true },
    status: { type: String, enum: ['in_progress', 'done'], required: true },
    response: { type: new Schema({ status: Number, body: Schema.Types.Mixed }, { _id: false }), default: undefined },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false }
);
idempotencyRecordSchema.index({ createdAt: 1 }, { expireAfterSeconds: 86_400 });

export type IdempotencyRecordDoc = InferSchemaType<typeof idempotencyRecordSchema>;
export const IdempotencyRecord = defineModel('IdempotencyRecord', idempotencyRecordSchema);
