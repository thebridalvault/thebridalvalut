import 'server-only';
import type { ClientSession } from 'mongoose';
import { describeDevice } from '@/lib/user-agent';
import { AuthSession } from '@/models/AuthSession';
import { User } from '@/models/User';
import type { DeviceSession } from '@/services/types';
import type { AcceptTokenInput, AccessRequest, ChangePasswordInput, StepUpInput } from '@/validators/auth';
import { containsEmailName, EMAIL_NAME_MESSAGE } from '@/validators/password';
import { ANONYMOUS, type Actor, type UserActor } from './actor';
import type { AuditEntry } from './audit';
import { assertNotPwned } from './breached';
import { sha256 } from './crypto';
import { withTransaction } from './db';
import { afterResponse, appUrl, sendTemplate } from './email';
import { ApiFailure, failures } from './errors';
import { STEP_UP_WINDOW_MS } from './permissions';
import { hashPassword, verifyPassword } from './password';
import { IDLE_TIMEOUT_MS, LOGIN_EMAIL_LIMIT } from './policy';
import { clear } from './rate-limit';
import { getStoreSettings } from './settings';
import { emailLink, issueLink, maskEmail, resolveLink } from './users';

/*
 * Self-service account security (docs/backend/security.md §17–§21): invite and reset links,
 * forgot password, step-up, password change and the signed-in devices list.
 */

type Audit = (entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;
type AuditAs = (actor: Actor, entry: AuditEntry, opts?: { session?: ClientSession; critical?: boolean }) => Promise<void>;

const passwordIssue = (message: string, path = ['password']) => new ApiFailure('VALIDATION_FAILED', message, { issues: [{ code: 'custom', path, message }] });

/** NIST rules the schema can't check without the account: no email name part, not breached. */
async function checkNewPassword(password: string, email: string, path = ['password']) {
  if (containsEmailName(password, email)) throw passwordIssue(EMAIL_NAME_MESSAGE, path);
  await assertNotPwned(password, path);
}

async function notifyPasswordChanged(user: { _id: unknown; name: string; email: string }, how: 'reset' | 'change', req: Request) {
  const settings = await getStoreSettings();
  await afterResponse(() => sendTemplate('password-changed', user.email, { name: user.name, changedAt: new Date().toISOString(), how, loginUrl: `${appUrl(req)}/login` }, settings, { userId: String(user._id) }));
}

/* ---------- invite and reset links (public) ---------- */

/** GET /api/invites/[token]: whether the link works, with the email masked (D-271). */
export async function linkInfo(raw: string, purpose: 'invite' | 'reset') {
  const user = await resolveLink(raw, purpose);
  return { email: maskEmail(user.email), name: user.name, purpose, expiresAt: user.token!.expiresAt.toISOString() };
}

/**
 * POST /api/invites/[token]/accept. Single use even under parallel requests: the update only
 * matches while the hash is unused and unexpired. An invite activates the account (the client
 * then signs in); a reset sets the password, clears the lockout, bumps sessionVersion (every
 * device signs out) and emails a notice. Both answer `{ email }` so the screen can pre-fill sign-in.
 */
export async function acceptLink(raw: string, input: AcceptTokenInput, req: Request, auditAs: AuditAs): Promise<{ email: string }> {
  const user = await resolveLink(raw, input.purpose);
  await checkNewPassword(input.password, user.email);
  const passwordHash = await hashPassword(input.password);
  const now = new Date();
  const unused = { _id: user._id, 'token.hash': sha256(raw), 'token.purpose': input.purpose, 'token.usedAt': null, 'token.expiresAt': { $gt: now } };
  const actor: UserActor = { type: 'user', id: String(user._id), role: user.role, sid: '' };

  if (input.purpose === 'invite') {
    const done = await User.findOneAndUpdate(
      { ...unused, status: 'invited' },
      { $set: { name: input.name, passwordHash, passwordChangedAt: now, passwordBreachedAt: null, status: 'active', 'token.usedAt': now, failedLoginCount: 0, lockedUntil: null } },
      { projection: { _id: 1 } }
    ).lean();
    if (!done) await resolveLink(raw, 'invite'); // throws the precise reason (used, expired)
    if (!done) throw new ApiFailure('INVITE_USED', 'This link has already been used.');
    await auditAs(actor, { action: 'user.invite.accept', entity: 'user', entityId: actor.id }, { critical: true });
    return { email: user.email };
  }

  await withTransaction(async (session) => {
    const done = await User.findOneAndUpdate(
      { ...unused, status: 'active' },
      { $set: { passwordHash, passwordChangedAt: now, passwordBreachedAt: null, 'token.usedAt': now, failedLoginCount: 0, lockedUntil: null }, $inc: { sessionVersion: 1 } },
      { projection: { _id: 1 }, session }
    ).lean();
    if (!done) throw new ApiFailure('INVITE_USED', 'This link has already been used.');
    await AuthSession.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: now, revokedReason: 'session_version' } }, { session });
    await auditAs(actor, { action: 'user.password.reset', entity: 'user', entityId: actor.id }, { session });
  }).catch(async (e) => {
    if (e instanceof ApiFailure && e.code === 'INVITE_USED') await resolveLink(raw, 'reset');
    throw e;
  });
  await clear(LOGIN_EMAIL_LIMIT, user.email);
  await notifyPasswordChanged(user, 'reset', req);
  return { email: user.email };
}

/**
 * POST /api/password-reset: the same 202 whether or not the email belongs to anyone. The link
 * is made and emailed after the response (afterResponse), so timing doesn't tell either.
 */
export async function requestPasswordReset(email: string, req: Request, auditAs: AuditAs) {
  await afterResponse(async () => {
    const user = await User.findOne({ email, status: 'active' }).select('name email role').lean();
    if (!user) return;
    const link = await issueLink(user._id, 'reset', req);
    await auditAs(ANONYMOUS, { action: 'user.password.reset_request', entity: 'user', entityId: String(user._id) });
    await emailLink(user, 'reset', link);
  });
}

/**
 * POST /api/access-requests (D-344): the same 202 whoever asks. After the response, every active
 * admin gets the request with a link that opens Staff › Invite filled in. Nothing is stored and
 * no account is made; an email that already has an account (any status) sends nothing, so the
 * answer never tells whether someone is on the team.
 */
export async function requestAccess(input: AccessRequest, req: Request, auditAs: AuditAs) {
  await afterResponse(async () => {
    if (await User.exists({ email: input.email })) return;
    const admins = await User.find({ role: 'admin', status: 'active' }).select('name email').lean();
    if (!admins.length) return;
    const settings = await getStoreSettings();
    const invite = new URL('/admin/staff', appUrl(req));
    invite.search = new URLSearchParams({ invite: '1', name: input.name, email: input.email }).toString();
    const data = { name: input.name, email: input.email, message: input.message, requestedAt: new Date().toISOString(), inviteUrl: invite.toString() };
    for (const a of admins) await sendTemplate('access-request', a.email, { ...data, adminName: a.name }, settings, { userId: String(a._id) });
    await auditAs(ANONYMOUS, { action: 'user.access_request', entity: 'user', meta: { admins: admins.length } });
  });
}

/* ---------- step-up and password change ---------- */

/**
 * POST /api/auth/step-up: the password again stamps `stepUpAt` on this device's AuthSession
 * (D-232; 5 minutes, D-273). Failures are audited.
 */
export async function stepUp(actor: UserActor, input: StepUpInput, audit: Audit): Promise<{ stepUpUntil: string }> {
  const user = await User.findById(actor.id).select('+passwordHash').lean();
  if (!user?.passwordHash) throw failures.unauthenticated();
  if (!(await verifyPassword(user.passwordHash, input.password))) {
    await audit({ action: 'user.step_up', outcome: 'failure', entity: 'user', entityId: actor.id, reason: 'wrong_password' });
    throw new ApiFailure('INVALID_CREDENTIALS', 'That password isn’t right.');
  }
  const now = new Date();
  await AuthSession.updateOne({ _id: actor.sid, userId: actor.id, revokedAt: null }, { $set: { stepUpAt: now } });
  // The success row isn't critical (a failed write is only logged), so the prompt doesn't wait for it.
  await afterResponse(() => audit({ action: 'user.step_up', entity: 'user', entityId: actor.id }));
  return { stepUpUntil: new Date(now.getTime() + STEP_UP_WINDOW_MS).toISOString() };
}

/**
 * POST /api/auth/password/change: needs the current password; bumps sessionVersion and moves
 * only this session to the new version, so every other device signs out (one transaction, so
 * this device is never caught between the two writes). Emails a notice.
 */
export async function changePassword(actor: UserActor, input: ChangePasswordInput, req: Request, audit: Audit) {
  const user = await User.findById(actor.id).select('+passwordHash name email').lean();
  if (!user?.passwordHash) throw failures.unauthenticated();
  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    await audit({ action: 'user.password.change', outcome: 'failure', entity: 'user', entityId: actor.id, reason: 'wrong_password' });
    throw passwordIssue('Your current password isn’t right.', ['currentPassword']);
  }
  await checkNewPassword(input.password, user.email);
  const passwordHash = await hashPassword(input.password);
  const now = new Date();
  await withTransaction(async (session) => {
    const after = await User.findOneAndUpdate({ _id: user._id }, { $set: { passwordHash, passwordChangedAt: now, passwordBreachedAt: null }, $inc: { sessionVersion: 1 } }, { returnDocument: 'after', projection: { sessionVersion: 1 }, session }).lean();
    await AuthSession.updateOne({ _id: actor.sid, userId: user._id }, { $set: { sessionVersion: after!.sessionVersion } }, { session });
    await AuthSession.updateMany({ userId: user._id, _id: { $ne: actor.sid }, revokedAt: null }, { $set: { revokedAt: now, revokedReason: 'self' } }, { session });
    await audit({ action: 'user.password.change', entity: 'user', entityId: actor.id }, { session });
  });
  await notifyPasswordChanged(user, 'change', req);
}

/* ---------- signed-in devices ---------- */

/** GET /api/me/sessions: this person's live sessions, newest activity first. */
export async function listSessions(actor: UserActor): Promise<{ items: DeviceSession[] }> {
  const now = Date.now();
  const user = await User.findById(actor.id).select('sessionVersion').lean();
  const rows = await AuthSession.find({ userId: actor.id, revokedAt: null, expiresAt: { $gt: new Date(now) }, sessionVersion: user?.sessionVersion ?? 0 })
    .select('userAgent createdAt lastSeenAt')
    .sort({ lastSeenAt: -1 })
    .limit(50)
    .lean<{ _id: unknown; userAgent?: string; createdAt?: Date; lastSeenAt: Date }[]>();
  return {
    items: rows
      .filter((s) => now - s.lastSeenAt.getTime() <= IDLE_TIMEOUT_MS[actor.role])
      .map((s) => ({ id: String(s._id), current: String(s._id) === actor.sid, device: describeDevice(s.userAgent), createdAt: (s.createdAt ?? s.lastSeenAt).toISOString(), lastSeenAt: s.lastSeenAt.toISOString() })),
  };
}

/** DELETE /api/me/sessions/[sid]: only one of your own; anyone else's reads as not found. */
export async function revokeOwnSession(actor: UserActor, sid: string, audit: Audit) {
  const r = await AuthSession.updateOne({ _id: sid, userId: actor.id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'self' } });
  if (r.modifiedCount !== 1) throw failures.notFound('That session');
  await audit({ action: 'session.revoke', entity: 'session', entityId: sid, reason: 'self' });
}

/** POST /api/me/sessions/revoke-others: every session but this one. */
export async function revokeOtherSessions(actor: UserActor, audit: Audit) {
  const r = await AuthSession.updateMany({ userId: actor.id, _id: { $ne: actor.sid }, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'self' } });
  await audit({ action: 'session.revoke', entity: 'user', entityId: actor.id, reason: 'others', meta: { revoked: r.modifiedCount } });
  return { revoked: r.modifiedCount };
}
