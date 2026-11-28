import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { defineModel } from './_shared';

/*
 * One-time operations made race-safe by a unique insert: the first caller to create
 * `{ _id: 'bootstrap' }` runs first-admin setup; every other gets a duplicate-key error.
 */
const systemFlagSchema = new Schema({ _id: { type: String, required: true }, at: { type: Date, required: true } }, { versionKey: false, strict: 'throw' });

export type SystemFlagDoc = InferSchemaType<typeof systemFlagSchema>;
export const SystemFlag = defineModel('SystemFlag', systemFlagSchema);
