import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { ROLES } from '@/validators/user';
import { appendOnly, defineModel } from './_shared';

/*
 * Append-only audit trail (G5, docs/backend/security.md §8). `before`, `after` and `meta` are
 * redacted by src/server/audit.ts. `entity`/`entityId` are the target (the prompt's
 * targetType/targetId); `entityId` is empty when there is none (a sign-in for an unknown email).
 */
const auditLogSchema = new Schema(
  {
    at: { type: Date, required: true },
    action: { type: String, required: true },
    outcome: { type: String, enum: ['success', 'failure', 'denied'], required: true, default: 'success' },
    actorType: { type: String, enum: ['user', 'device', 'system', 'anonymous'], required: true },
    actorId: Schema.Types.ObjectId,
    actorRole: { type: String, enum: ROLES },
    entity: { type: String, required: true },
    entityId: String,
    before: Schema.Types.Mixed,
    after: Schema.Types.Mixed,
    reason: { type: String, maxlength: 500 },
    /** pepperHash(ip). */
    ipHash: String,
    userAgent: { type: String, maxlength: 300 },
    requestId: String,
    meta: Schema.Types.Mixed,
  },
  { versionKey: false }
);
appendOnly(auditLogSchema, 'AuditLog');
/**
 * Retention (B8, D-350): rows older than two years are removed by the database's TTL monitor, never
 * by the app (bv_app can't delete audit rows). Changing it: edit here, then `npm run db:indexes`.
 */
export const AUDIT_RETENTION_DAYS = 730;
auditLogSchema.index({ at: 1 }, { expireAfterSeconds: AUDIT_RETENTION_DAYS * 86_400 });
auditLogSchema.index({ entity: 1, entityId: 1, at: -1 });
auditLogSchema.index({ actorId: 1, at: -1 });
auditLogSchema.index({ action: 1, at: -1 });

export type AuditLogDoc = InferSchemaType<typeof auditLogSchema>;
export const AuditLog = defineModel('AuditLog', auditLogSchema);
