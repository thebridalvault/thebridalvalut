import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { WISHLIST_STATUSES } from '@/lib/constants';
import { WISH_MODES } from '@/lib/kiosk-constants';
import { day, defineModel, ref } from './_shared';

/*
 * Kiosk wishlist (D-17, D-184–D-188). Queue order = createdAt (server) then seq. The phone is
 * sealed like a customer's (B6, D-323): AES-GCM bound to `wishlist:<id>:phone`, plus the same
 * blind index customers use (`phoneIndexOf`), so "same number" and erasure match without plaintext.
 */
const wishlistSchema = new Schema(
  {
    code: { type: String, required: true, match: /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/ },
    seq: { type: Number, required: true },
    items: {
      type: [new Schema({ productId: { ...ref('Product'), required: true }, mode: { type: String, enum: WISH_MODES, required: true }, note: { type: String, maxlength: 200 }, addedAt: Date }, { _id: false })],
      required: true,
    },
    customerName: { type: String, required: true, maxlength: 80 },
    phoneEnc: String,
    phoneIndex: String,
    eventDate: day,
    deviceId: { ...ref('KioskDevice'), required: true },
    createdKey: { type: String, required: true },
    status: { type: String, enum: WISHLIST_STATUSES, required: true, default: 'open' },
    claimedBy: ref('User'),
    claimedAt: Date,
    orderId: ref('Order'),
    dismissedBy: ref('User'),
    dismissedAt: Date,
    expiresAt: { type: Date, required: true },
    /** expiresAt + 30 days; the TTL index removes the document then. */
    purgeAt: { type: Date, required: true },
  },
  { timestamps: true }
);
wishlistSchema.index({ code: 1 }, { unique: true, partialFilterExpression: { status: 'open' } });
wishlistSchema.index({ status: 1, createdAt: 1, seq: 1 });
wishlistSchema.index({ phoneIndex: 1 });
wishlistSchema.index({ deviceId: 1, createdKey: 1 }, { unique: true });
wishlistSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

export type WishlistDoc = InferSchemaType<typeof wishlistSchema>;
export const Wishlist = defineModel('Wishlist', wishlistSchema);
