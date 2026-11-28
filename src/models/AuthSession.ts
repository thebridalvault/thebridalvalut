import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { defineModel, ref } from './_shared';

/*
 * One per sign-in: backs the session list and revocation (D-233). The JWT carries a random
 * 32-byte `sid`; only its SHA-256 is stored, so a database copy can't be replayed as a session.
 * `_id` is the public handle the session list (B2) uses to revoke one.
 */
const authSessionSchema = new Schema(
  {
    tokenHash: { type: String, required: true },
    userId: { ...ref('User'), required: true },
    /** User.sessionVersion at sign-in; a bump ends this session. */
    sessionVersion: { type: Number, required: true },
    lastSeenAt: { type: Date, required: true },
    userAgent: { type: String, maxlength: 300 },
    /** pepperHash(ip); the raw address is never stored. */
    ipHash: String,
    /** Last step-up on this device (POST /api/auth/step-up, D-232); sensitive routes need it recent. */
    stepUpAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, enum: ['signout', 'idle', 'user_inactive', 'session_version', 'admin', 'self', 'incident'] },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' }
);
authSessionSchema.index({ tokenHash: 1 }, { unique: true });
authSessionSchema.index({ userId: 1, revokedAt: 1 });
authSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type AuthSessionDoc = InferSchemaType<typeof authSessionSchema>;
export const AuthSession = defineModel('AuthSession', authSessionSchema);
