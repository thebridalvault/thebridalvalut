import 'server-only';
import mongoose, { type ClientSession } from 'mongoose';
import { AuthSession } from '@/models/AuthSession';
import { Counter } from '@/models/Counter';
import { User } from '@/models/User';
import type { InviteLink, StaffDirectoryEntry, UserDTO } from '@/services/types';
import type { InviteUserInput, UpdateUserInput, UserListQuery } from '@/validators/user';
import type { UserActor } from './actor';
import { writeAudit, type AuditEntry } from './audit';
import { randomToken, sha256 } from './crypto';
import { withTransaction } from './db';
import { appUrl, sendTemplate } from './email';
import { ApiFailure, failures } from './errors';
import { LOGIN_EMAIL_LIMIT, RESET_TOKEN_TTL_MS } from './policy';
import { clear } from './rate-limit';
import { getStoreSettings } from './settings';
import { sendInviteWhatsApp } from './whatsapp';

/*
 * Staff accounts (AD-06, docs/backend/security.md §20). A user has at most one link at a time
 * (D-03): `token { hash, purpose, expiresAt, usedAt }`, the hash a SHA-256 of 32 random bytes.
 * Only the hash is stored; the raw link is returned once to the admin who made it and emailed.
 * A used link keeps its hash with `usedAt`, so a second use answers INVITE_USED (D-271).
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;

interface UserRow {
  _id: unknown;
  name: string;
  email: string;
  phone?: string | null;
  role: 'admin' | 'staff';
  status: 'invited' | 'active' | 'deactivated';
  lastLoginAt?: Date | null;
  lockedUntil?: Date | null;
  createdAt?: Date;
  token?: { purpose: 'invite' | 'reset'; expiresAt: Date; usedAt?: Date | null } | null;
}

const DTO_FIELDS = 'name email phone role status lastLoginAt lockedUntil createdAt +token';

export function userDto(u: UserRow, now = Date.now()): UserDTO {
  const live = u.token && !u.token.usedAt ? u.token : null;
  return {
    id: String(u._id),
    name: u.name,
    email: u.email,
    ...(u.phone ? { phone: u.phone } : {}),
    role: u.role,
    status: u.status,
    ...(u.lastLoginAt ? { lastLoginAt: u.lastLoginAt.toISOString() } : {}),
    ...(live ? { invite: { purpose: live.purpose, expiresAt: live.expiresAt.toISOString() } } : {}),
    ...(u.lockedUntil && u.lockedUntil.getTime() > now ? { lockedUntil: u.lockedUntil.toISOString() } : {}),
    createdAt: (u.createdAt ?? new Date(0)).toISOString(),
  };
}

const STATUS_ORDER = { active: 0, invited: 1, deactivated: 2 } as const;

/** GET /api/users: active first, then invited, then deactivated; by name within each. */
export async function listUsers(q: UserListQuery) {
  const filter: Record<string, unknown> = { deletedAt: null };
  if (q.status) filter.status = q.status;
  if (q.role) filter.role = q.role;
  // A boutique team is small: sort in memory for the status order, bounded all the same.
  const rows = await User.find(filter).select(DTO_FIELDS).limit(2000).lean<UserRow[]>();
  rows.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name));
  const start = (q.page - 1) * q.pageSize;
  return { items: rows.slice(start, start + q.pageSize).map((u) => userDto(u)), page: q.page, pageSize: q.pageSize, total: rows.length };
}

/** GET /api/users/directory (D-208): active people, id, name and role only. */
export async function directory(): Promise<{ users: StaffDirectoryEntry[] }> {
  const rows = await User.find({ status: 'active' }).select('name role').sort({ name: 1 }).lean();
  return { users: rows.map((u) => ({ id: String(u._id), name: u.name, role: u.role })) };
}

/** A deleted person (deleteUser) is gone as far as every admin action is concerned. */
async function findRow(id: string): Promise<UserRow> {
  const u = await User.findOne({ _id: id, deletedAt: null }).select(DTO_FIELDS).lean<UserRow>();
  if (!u) throw failures.notFound('That person');
  return u;
}

/* ---------- links ---------- */

const linkPath = (purpose: 'invite' | 'reset') => (purpose === 'invite' ? 'accept-invite' : 'reset-password');

/** Stores a fresh link (replacing any earlier one) and returns it; the raw token is never stored. */
async function issueLink(userId: unknown, purpose: 'invite' | 'reset', req: Request, session?: ClientSession): Promise<InviteLink & { raw: string }> {
  const ttl = purpose === 'invite' ? (await getStoreSettings()).inviteExpiryHours * 3_600_000 : RESET_TOKEN_TTL_MS;
  const raw = randomToken(32);
  const expiresAt = new Date(Date.now() + ttl);
  await User.updateOne({ _id: userId }, { $set: { token: { hash: sha256(raw), purpose, expiresAt } } }, { session });
  return { raw, url: `${appUrl(req)}/${linkPath(purpose)}/${raw}`, expiresAt: expiresAt.toISOString() };
}

async function emailLink(user: { _id: unknown; name: string; email: string; role: 'admin' | 'staff' }, purpose: 'invite' | 'reset', link: InviteLink, byName?: string) {
  const settings = await getStoreSettings();
  if (purpose === 'invite') {
    return sendTemplate('staff-invite', user.email, { name: user.name, invitedBy: byName ?? settings.storeName, role: user.role, url: link.url, expiresAt: link.expiresAt }, settings, { userId: String(user._id) });
  }
  return sendTemplate('password-reset', user.email, { name: user.name, url: link.url, expiresAt: link.expiresAt, ...(byName ? { sentByAdmin: byName } : {}) }, settings, { userId: String(user._id) });
}

/** Invites also go out on WhatsApp when the person has a number (D-320); never throws. */
async function whatsappInvite(user: { name: string; phone?: string | null }, link: InviteLink) {
  const { storeName } = await getStoreSettings();
  return sendInviteWhatsApp(user.phone, { name: user.name, storeName, url: link.url });
}

const linkFailure = {
  invalid: () => new ApiFailure('INVITE_INVALID', 'This link isn’t valid. Ask your admin for a new one.'),
  used: () => new ApiFailure('INVITE_USED', 'This link has already been used.'),
  expired: () => new ApiFailure('INVITE_EXPIRED', 'This link has expired. Ask for a new one.'),
};

/** p•••••@example.com: enough for the right person to recognise, little for anyone holding a leaked link. */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  const keep = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${keep}${'•'.repeat(Math.max(3, local.length - keep.length))}@${domain}`;
}

/**
 * The user a raw link belongs to, if it is still usable for that purpose: unknown hash or wrong
 * purpose → INVITE_INVALID; used → INVITE_USED; past expiry → INVITE_EXPIRED. A link also stops
 * working if the account moved on (an invite once active, a reset once deactivated).
 */
export async function resolveLink(raw: string, purpose: 'invite' | 'reset', now = Date.now()) {
  if (raw.length < 32 || raw.length > 128) throw linkFailure.invalid();
  const user = await User.findOne({ 'token.hash': sha256(raw) }).select('name email role status +token').lean<UserRow>();
  const t = user?.token;
  if (!user || !t || t.purpose !== purpose) throw linkFailure.invalid();
  if (t.usedAt) throw linkFailure.used();
  if (t.expiresAt.getTime() <= now) throw linkFailure.expired();
  if ((purpose === 'invite' && user.status !== 'invited') || (purpose === 'reset' && user.status !== 'active')) throw linkFailure.invalid();
  return user;
}

/* ---------- admin actions ---------- */

/** POST /api/users: an invited user plus a link (returned once, also emailed and sent on WhatsApp). */
export async function inviteUser(input: InviteUserInput, actor: UserActor, req: Request, audit: Audit) {
  if (await User.exists({ email: input.email })) throw new ApiFailure('DUPLICATE_EMAIL', 'Someone with this email is already on the team.');
  let created;
  try {
    created = await User.create({ name: input.name, email: input.email, phone: input.phone, role: input.role, status: 'invited', createdBy: actor.id });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new ApiFailure('DUPLICATE_EMAIL', 'Someone with this email is already on the team.');
    throw e;
  }
  const link = await issueLink(created._id, 'invite', req);
  await audit({ action: 'user.invite', entity: 'user', entityId: String(created._id), after: { role: input.role, status: 'invited' } }, { critical: true });
  const me = await User.findById(actor.id).select('name').lean();
  await emailLink({ _id: created._id, name: input.name, email: input.email, role: input.role }, 'invite', link, me?.name);
  const whatsapp = await whatsappInvite(input, link);
  return { user: userDto(await findRow(String(created._id))), invite: { url: link.url, expiresAt: link.expiresAt, whatsapp } };
}

/** Serialises changes that could remove the last active admin: every such transaction writes this row, so two at once conflict and one retries (no write skew). */
const lockAdmins = (session: ClientSession) => Counter.updateOne({ _id: 'lock:admins' }, { $inc: { seq: 1 } }, { upsert: true, session });

/**
 * PATCH /api/users/[id]. Admins can't change their own role or status (D-81); the last active
 * admin can't be demoted or deactivated (checked inside the transaction); an invited person
 * activates by accepting, not here. A role or status change bumps sessionVersion, so every
 * session of that person ends on its next request; deactivating also kills a pending link.
 */
export async function updateUser(id: string, input: UpdateUserInput, actor: UserActor, audit: Audit) {
  await withTransaction(async (session) => {
    const user = await User.findOne({ _id: id, deletedAt: null }).select('role status name').session(session).lean();
    if (!user) throw failures.notFound('That person');
    const roleChanges = input.role !== undefined && input.role !== user.role;
    const statusChanges = input.status !== undefined && input.status !== user.status;
    if ((roleChanges || statusChanges) && id === actor.id) {
      throw new ApiFailure('SELF_CHANGE_NOT_ALLOWED', 'You can’t change your own role or deactivate yourself. Ask another admin.');
    }
    if (statusChanges && input.status === 'active' && user.status === 'invited') {
      throw new ApiFailure('INVALID_TRANSITION', 'This person hasn’t accepted their invite yet. Send them a new invite instead.', { from: 'invited', action: 'activate' });
    }
    const losesAdmin = user.role === 'admin' && user.status === 'active' && ((roleChanges && input.role === 'staff') || (statusChanges && input.status === 'deactivated'));
    if (losesAdmin) {
      await lockAdmins(session);
      const others = await User.countDocuments({ _id: { $ne: user._id }, role: 'admin', status: 'active' }).session(session);
      if (others === 0) throw new ApiFailure('LAST_ADMIN', 'The store needs at least one active admin. Make someone else an admin first.');
    }

    const $set: Record<string, unknown> = {};
    if (roleChanges) $set.role = input.role;
    if (statusChanges) $set.status = input.status;
    if (input.name !== undefined && input.name !== user.name) $set.name = input.name;
    if (Object.keys($set).length === 0) return;
    const update: Record<string, unknown> = { $set };
    if (roleChanges || statusChanges) update.$inc = { sessionVersion: 1 };
    if (statusChanges && input.status === 'deactivated') update.$unset = { token: 1 };
    await User.updateOne({ _id: user._id }, update, { session });

    if (roleChanges) await audit({ action: 'user.role', entity: 'user', entityId: id, before: { role: user.role }, after: { role: input.role } }, { session });
    if (statusChanges) await audit({ action: 'user.status', entity: 'user', entityId: id, before: { status: user.status }, after: { status: input.status } }, { session });
    if ($set.name) await audit({ action: 'user.update', entity: 'user', entityId: id, before: { name: user.name }, after: { name: input.name } }, { session });
  });
  return { user: userDto(await findRow(id)) };
}

/** POST /api/users/[id]/invite: a fresh invite (invited people, also on WhatsApp) or reset link (active people); the old one stops working. */
export async function sendLink(id: string, purpose: 'invite' | 'reset', actor: UserActor, req: Request, audit: Audit): Promise<InviteLink> {
  const user = await findRow(id);
  if (purpose === 'invite' && user.status !== 'invited') {
    throw new ApiFailure('INVALID_TRANSITION', 'This person already has an account. Send a password reset link instead.', { from: user.status, action: 'invite' });
  }
  if (purpose === 'reset' && user.status !== 'active') {
    throw new ApiFailure('INVALID_TRANSITION', 'Only active accounts can reset their password.', { from: user.status, action: 'reset' });
  }
  const link = await issueLink(user._id, purpose, req);
  await audit({ action: purpose === 'invite' ? 'user.invite' : 'user.password.reset_link', entity: 'user', entityId: id, meta: { resend: purpose === 'invite' } }, { critical: true });
  const me = await User.findById(actor.id).select('name').lean();
  await emailLink(user, purpose, link, me?.name);
  if (purpose === 'reset') return { url: link.url, expiresAt: link.expiresAt };
  return { url: link.url, expiresAt: link.expiresAt, whatsapp: await whatsappInvite(user, link) };
}

/** DELETE /api/users/[id]/invite: the pending link stops working (D-82). */
export async function revokeLink(id: string, audit: Audit) {
  const user = await findRow(id);
  await User.updateOne({ _id: user._id }, { $unset: { token: 1 } });
  await audit({ action: 'user.invite.revoke', entity: 'user', entityId: id }, { critical: true });
}

/**
 * DELETE /api/users/[id] (D-321). Not yourself, and never the last active admin (checked inside
 * the transaction, like updateUser). Someone who never accepted their invite has no history, so
 * the row goes. Anyone else stays as a tombstone holding only their name, so sales, bookings and
 * payments still say who handled them: email, phone, password and any link are
 * erased, every session ends, and they leave every list. Their email can be invited again.
 */
export async function deleteUser(id: string, actor: UserActor, audit: Audit) {
  if (id === actor.id) throw new ApiFailure('SELF_CHANGE_NOT_ALLOWED', 'You can’t delete your own account. Ask another admin.');
  await withTransaction(async (session) => {
    const user = await User.findOne({ _id: id, deletedAt: null }).select('role status').session(session).lean();
    if (!user) throw failures.notFound('That person');
    if (user.role === 'admin' && user.status === 'active') {
      await lockAdmins(session);
      const others = await User.countDocuments({ _id: { $ne: user._id }, role: 'admin', status: 'active' }).session(session);
      if (others === 0) throw new ApiFailure('LAST_ADMIN', 'The store needs at least one active admin. Make someone else an admin first.');
    }
    const erased = user.status !== 'invited';
    if (erased) {
      const now = new Date();
      await User.updateOne(
        { _id: user._id },
        {
          $set: { email: `deleted-${id}@deleted.invalid`, status: 'deactivated', passwordHash: null, deletedAt: now, failedLoginCount: 0, lockedUntil: null },
          // `mfa`: two-step sign-in data from before D-343, no longer in the schema (hence strict: false).
          $unset: { phone: 1, token: 1, lastLoginIpHash: 1, mfa: 1 },
          $inc: { sessionVersion: 1 },
        },
        { session, strict: false }
      );
      await AuthSession.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: now, revokedReason: 'admin' } }, { session });
    } else {
      await User.deleteOne({ _id: user._id }, { session });
    }
    await audit({ action: 'user.delete', entity: 'user', entityId: id, before: { role: user.role, status: user.status }, meta: { erased } }, { session });
  });
}

/** POST /api/users/[id]/unlock: ends a sign-in lock and the email's throttle window. */
export async function unlockUser(id: string, audit: Audit) {
  const user = await findRow(id);
  await User.updateOne({ _id: user._id }, { $set: { failedLoginCount: 0, lockedUntil: null } });
  await clear(LOGIN_EMAIL_LIMIT, user.email);
  await audit({ action: 'user.unlock', entity: 'user', entityId: id, before: { locked: Boolean(user.lockedUntil && user.lockedUntil.getTime() > Date.now()) } }, { critical: true });
  return { user: userDto(await findRow(id)) };
}

/** POST /api/users/[id]/sign-out: every session of that person ends on its next request. */
export async function signOutEverywhere(id: string, audit: Audit) {
  const user = await findRow(id);
  const now = new Date();
  let revoked = 0;
  await withTransaction(async (session) => {
    await User.updateOne({ _id: user._id }, { $inc: { sessionVersion: 1 } }, { session });
    revoked = (await AuthSession.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: now, revokedReason: 'admin' } }, { session })).modifiedCount;
    await audit({ action: 'session.revoke', entity: 'user', entityId: id, reason: 'admin', meta: { revoked } }, { session });
  });
  return { revoked };
}

/**
 * Runbooks (B8, docs/backend/runbooks.md): ends every session, or every session of one person, on
 * its next request, from the command line (`npm run auth:revoke-sessions`). Audited as the system.
 */
export async function revokeSessionsForIncident(opts: { userId?: string } = {}): Promise<{ users: number; revoked: number }> {
  const now = new Date();
  const who = opts.userId ? { _id: new mongoose.Types.ObjectId(opts.userId) } : {};
  let users = 0;
  let revoked = 0;
  await withTransaction(async (session) => {
    users = (await User.updateMany(who, { $inc: { sessionVersion: 1 } }, { session })).modifiedCount;
    revoked = (await AuthSession.updateMany({ ...(opts.userId ? { userId: who._id } : {}), revokedAt: null }, { $set: { revokedAt: now, revokedReason: 'incident' } }, { session })).modifiedCount;
    await writeAudit({ type: 'cron' }, { action: 'session.revoke', entity: 'user', entityId: opts.userId, reason: 'incident', meta: { users, revoked, everyone: !opts.userId } }, { session });
  });
  return { users, revoked };
}

export { issueLink, emailLink };
