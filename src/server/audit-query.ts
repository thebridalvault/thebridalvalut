import 'server-only';
import mongoose, { type QueryFilter, type Types } from 'mongoose';
import { addDays, storeDayStart } from '@/lib/dates';
import { AuditLog, type AuditLogDoc } from '@/models/AuditLog';
import type { AuditDTO } from '@/services/types';
import type { AuditQuery } from '@/validators/audit';
import { userNames } from './booking-views';
import { ApiFailure } from './errors';
import { getStoreSettings } from './settings';

/*
 * GET /api/audit (AD-10, Admin, read-only; D-338). Newest first, paged by an opaque cursor over
 * (at, _id), so rows written while someone pages never shift or repeat a page. Rows were redacted
 * when written (src/server/audit.ts): no secrets or personal data to strip here. Indexes:
 * { action, at }, { actorId, at }, { entity, entityId, at }, plus _id for the plain list.
 */

export interface AuditRow extends AuditDTO {
  id: string;
  outcome: 'success' | 'failure' | 'denied';
  actorRole?: string;
  requestId?: string;
  meta?: unknown;
}

type Row = AuditLogDoc & { _id: Types.ObjectId };

const encodeCursor = (r: { at: Date; _id: Types.ObjectId }) => Buffer.from(`${r.at.getTime()}.${String(r._id)}`).toString('base64url');

function decodeCursor(cursor: string): { at: Date; id: Types.ObjectId } {
  const [ms, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('.');
  if (!ms || !/^\d{1,15}$/.test(ms) || !id || !/^[a-f0-9]{24}$/.test(id)) {
    throw new ApiFailure('VALIDATION_FAILED', 'That page link isn’t valid.', { issues: [{ code: 'custom', path: ['cursor'], message: 'That page link isn’t valid.' }] });
  }
  return { at: new Date(Number(ms)), id: new mongoose.Types.ObjectId(id) };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function listAudit(q: AuditQuery): Promise<{ items: AuditRow[]; nextCursor: string | null }> {
  const and: QueryFilter<Row>[] = [];
  if (q.actorId) and.push({ actorId: new mongoose.Types.ObjectId(q.actorId) });
  if (q.actorType) and.push({ actorType: q.actorType });
  // "booking.*" = every booking action: an anchored prefix, which the { action, at } index serves.
  if (q.action) and.push({ action: q.action.endsWith('*') ? { $regex: `^${escapeRegex(q.action.slice(0, -1))}` } : q.action });
  if (q.entity) and.push({ entity: q.entity });
  if (q.entityId) and.push({ entityId: q.entityId });
  if (q.outcome) and.push({ outcome: q.outcome });
  if (q.from || q.to) {
    const { timezone } = await getStoreSettings();
    and.push({ at: { ...(q.from ? { $gte: storeDayStart(q.from, timezone) } : {}), ...(q.to ? { $lt: storeDayStart(addDays(q.to, 1), timezone) } : {}) } });
  }
  if (q.cursor) {
    const c = decodeCursor(q.cursor);
    and.push({ $or: [{ at: { $lt: c.at } }, { at: c.at, _id: { $lt: c.id } }] });
  }
  const rows = await AuditLog.find(and.length ? { $and: and } : {})
    .sort({ at: -1, _id: -1 })
    .limit(q.limit + 1)
    .lean<Row[]>();
  const page = rows.slice(0, q.limit);
  const by = await userNames(page.filter((r) => r.actorType === 'user').map((r) => r.actorId));
  const items = page.map((a): AuditRow => {
    const type = a.actorType === 'user' ? 'user' : a.actorType === 'device' ? 'device' : 'system';
    const who = a.actorType === 'user' ? by(a.actorId) : a.actorType === 'device' ? { id: String(a.actorId ?? ''), name: 'Kiosk' } : { id: a.actorType, name: a.actorType === 'anonymous' ? 'Not signed in' : 'Automatic' };
    return {
      id: String(a._id),
      at: a.at.toISOString(),
      actor: { type, ...who },
      ...(a.actorRole ? { actorRole: a.actorRole } : {}),
      action: a.action,
      outcome: a.outcome,
      entity: a.entity,
      entityId: a.entityId ?? '',
      ...(a.before !== undefined ? { before: a.before } : {}),
      ...(a.after !== undefined ? { after: a.after } : {}),
      ...(a.reason ? { reason: a.reason } : {}),
      ...(a.meta !== undefined ? { meta: a.meta } : {}),
      ...(a.requestId ? { requestId: a.requestId } : {}),
    };
  });
  return { items, nextCursor: rows.length > q.limit ? encodeCursor(page.at(-1)!) : null };
}
