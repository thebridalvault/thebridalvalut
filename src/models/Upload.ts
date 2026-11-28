import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { UPLOAD_KINDS } from '@/validators/upload';
import { defineModel, ref } from './_shared';

/* A signed direct upload (Cloudinary, D-378) waiting for its `complete` call (D-238). Single use, TTL 1 h. */
export { UPLOAD_KINDS };

const uploadSchema = new Schema(
  {
    _id: { type: String, required: true },
    kind: { type: String, enum: UPLOAD_KINDS, required: true },
    userId: { ...ref('User'), required: true },
    customerId: ref('Customer'),
    contentType: { type: String, required: true },
    size: { type: Number, required: true, min: 1 },
    tmpKey: { type: String, required: true },
    /** The final object key once completed. */
    finalKey: String,
    /** Product images: the blurred placeholder, picked up when the product is saved (B3). */
    placeholder: { type: String, maxlength: 1500 },
    status: { type: String, enum: ['pending', 'used'], required: true, default: 'pending' },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false }
);
uploadSchema.index({ createdAt: 1 }, { expireAfterSeconds: 3600 });

export type UploadDoc = InferSchemaType<typeof uploadSchema>;
export const Upload = defineModel('Upload', uploadSchema);
