import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { ROLES, USER_STATUSES } from '@/validators/user';
import { defineModel, ref } from './_shared';

/*
 * data-model.md §1 users. Tokens live on the user (D-03); sessionVersion revokes every session
 * (D-233). Secrets are `select: false`: a query gets them only by asking (`+passwordHash`), and
 * toJSON/toObject strip them anyway. Unknown fields throw instead of being dropped silently.
 */
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    /** Mobile with country code (validators/user staffPhoneSchema); required on invite, absent on older accounts. */
    phone: { type: String, trim: true, maxlength: 30 },
    role: { type: String, enum: ROLES, required: true },
    status: { type: String, enum: USER_STATUSES, required: true, default: 'invited' },
    passwordHash: { type: String, default: null, select: false },
    /** Set whenever the owner picks the password (setup, invite, reset, change). Empty = a first sign-in must change it (D-343). */
    passwordChangedAt: Date,
    /** B8 (ASVS 2.1.7, D-361): the password turned up in a known breach at sign-in; it must be changed before anything else. Cleared by any new password. */
    passwordBreachedAt: Date,
    token: {
      type: new Schema({ hash: { type: String, required: true }, purpose: { type: String, enum: ['invite', 'reset'], required: true }, expiresAt: { type: Date, required: true }, usedAt: Date }, { _id: false }),
      default: undefined,
      select: false,
    },
    /** Consecutive wrong passwords; reset by a good sign-in or when the lock starts (policy.ts). */
    failedLoginCount: { type: Number, default: 0, min: 0 },
    lockedUntil: { type: Date, default: null },
    sessionVersion: { type: Number, default: 0 },
    lastLoginAt: Date,
    /** pepperHash(ip): the raw address is never stored (data-model §4). */
    lastLoginIpHash: String,
    /** D-340: browsers + systems this account signed in from (keyed hashes of "Chrome on Windows"), newest last, ≤ 10. */
    knownDevices: { type: [new Schema({ key: { type: String, required: true }, lastSeenAt: { type: Date, required: true } }, { _id: false })], default: undefined },
    createdBy: ref('User'),
    /** Deleted by an admin (users.ts deleteUser): contact details and secrets erased, the name kept for history, hidden from every list. */
    deletedAt: Date,
  },
  {
    timestamps: true,
    strict: 'throw',
    toJSON: { transform: (_doc, ret) => stripSecrets(ret) },
    toObject: { transform: (_doc, ret) => stripSecrets(ret) },
  }
);
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ 'token.hash': 1 }, { unique: true, sparse: true });
userSchema.index({ status: 1, role: 1 });

function stripSecrets(ret: Record<string, unknown>) {
  delete ret.passwordHash;
  delete ret.token;
  // Two-step sign-in data from before D-343 can still sit on older documents.
  delete ret.mfa;
  return ret;
}

export type UserDoc = InferSchemaType<typeof userSchema>;
export const User = defineModel('User', userSchema);
