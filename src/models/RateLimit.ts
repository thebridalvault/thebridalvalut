import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { defineModel } from './_shared';

/* Fixed-window counters (D-243): `_id` = `<name>:<pepperHash(subject)>:<windowStart>`. */
const rateLimitSchema = new Schema(
  { _id: { type: String, required: true }, count: { type: Number, required: true }, expiresAt: { type: Date, required: true } },
  { versionKey: false }
);
rateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type RateLimitDoc = InferSchemaType<typeof rateLimitSchema>;
export const RateLimit = defineModel('RateLimit', rateLimitSchema);
