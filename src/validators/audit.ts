import { z } from 'zod';
import { DateOnly, ObjectId } from './common';

/*
 * GET /api/audit (Admin, read-only): filters by actor, action, target (entity + id), outcome and
 * store days; newest first with an opaque cursor, so rows written while paging never shift a page
 * (D-338).
 */
export const AUDIT_OUTCOMES = ['success', 'failure', 'denied'] as const;

export const auditQuerySchema = z
  .object({
    actorId: ObjectId.optional(),
    actorType: z.enum(['user', 'device', 'system', 'anonymous']).optional(),
    action: z
      .string()
      .trim()
      .max(60)
      .regex(/^[a-z_.]+\*?$/, 'Use an action like booking.cancel, or booking.* for every booking action.')
      .optional(),
    entity: z.string().trim().max(40).regex(/^[a-z_]+$/, 'Use an entity like booking.').optional(),
    entityId: z.string().trim().max(64).optional(),
    outcome: z.enum(AUDIT_OUTCOMES).optional(),
    from: DateOnly.optional(),
    to: DateOnly.optional(),
    cursor: z
      .string()
      .max(80)
      .regex(/^[A-Za-z0-9_-]+$/, 'That page link isn’t valid.')
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { path: ['to'], message: 'Choose a start date on or before the end date.' })
  .refine((q) => !q.entityId || q.entity, { path: ['entity'], message: 'Choose the kind of record with its id.' });

export type AuditQuery = z.output<typeof auditQuerySchema>;
