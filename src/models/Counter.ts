import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { defineModel } from './_shared';

/* `invoice:2026`, `booking:2026`, `receipt:2026`, `wishlist`, `cron:daily:<day>` (D-193). */
const counterSchema = new Schema({ _id: { type: String, required: true }, seq: { type: Number, required: true, default: 0 } }, { versionKey: false });

export type CounterDoc = InferSchemaType<typeof counterSchema>;
export const Counter = defineModel('Counter', counterSchema);
