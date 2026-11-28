import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { defineModel } from './_shared';

const categorySchema = new Schema({ name: { type: String, required: true, trim: true, maxlength: 40 } }, { timestamps: true });
// Case-insensitive unique name (D-80).
categorySchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

export type CategoryDoc = InferSchemaType<typeof categorySchema>;
export const Category = defineModel('Category', categorySchema);
