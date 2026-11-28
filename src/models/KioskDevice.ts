import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { defineModel, ref } from './_shared';

/* A paired kiosk (D-04). Only hashes of the pairing code and the cookie value are stored. */
const kioskDeviceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    pairingCodeHash: String,
    pairingExpiresAt: Date,
    deviceTokenHash: String,
    pairedAt: Date,
    lastSeenAt: Date,
    revokedAt: { type: Date, default: null },
    createdBy: { ...ref('User'), required: true },
  },
  { timestamps: true }
);
kioskDeviceSchema.index({ deviceTokenHash: 1 }, { unique: true, sparse: true });
kioskDeviceSchema.index({ pairingCodeHash: 1 }, { sparse: true });

export type KioskDeviceDoc = InferSchemaType<typeof kioskDeviceSchema>;
export const KioskDevice = defineModel('KioskDevice', kioskDeviceSchema);
