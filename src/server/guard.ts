import 'server-only';
import { getToken } from '@auth/core/jwt';
import { SESSION_COOKIE } from '@/auth.config';
import { AuthSession } from '@/models/AuthSession';
import type { PasswordChangeReason } from '@/lib/auth/types';
import { User } from '@/models/User';
import type { UserRole } from '@/validators/user';
import type { UserActor } from './actor';
import { writeAudit } from './audit';
import { sha256 } from './crypto';
import { connectDb } from './db';
import { requireEnv } from './env';
import { failures } from './errors';
import { can, type Permission } from './permissions';
import { IDLE_TIMEOUT_MS, LAST_SEEN_THROTTLE_MS, passwordChangeReasonOf } from './policy';
import { getClientIp, getUserAgent } from './request';

/*
 * Who is signed in, decided from the database on every request (docs/backend/security.md §10).
 * The cookie is an encrypted Auth.js JWT read here on the server, so `sid` never reaches the
 * browser. Then, in order: the AuthSession exists, isn't revoked or expired; the user exists,
 * matches, is active, and has the same sessionVersion; the idle timeout hasn't passed (else the
 * session is revoked). The role comes from the user row, never from the token.
 */

export interface AuthContext {
  /** `mustChangePassword`: the password was never changed by its owner (D-343) or turned up in a breach (D-361). */
  user: { id: string; name: string; email: string; role: UserRole; mustChangePassword: boolean; passwordChangeReason?: PasswordChangeReason };
  /** AuthSession `_id` (public handle), absolute expiry, when idleness would end it, and the last step-up. */
  session: { id: string; expiresAt: Date; idleExpiresAt: Date; stepUpAt: Date | null };
  ip: string;
  userAgent?: string;
}

export type RevokeReason = 'signout' | 'idle' | 'user_inactive' | 'session_version' | 'admin' | 'self';

/** Marks one session revoked; true if this call revoked it. */
export async function revokeSession(id: unknown, reason: RevokeReason, now = new Date()): Promise<boolean> {
  const r = await AuthSession.updateOne({ _id: id, revokedAt: null }, { $set: { revokedAt: now, revokedReason: reason } });
  return r.modifiedCount === 1;
}

/** Revokes the session a raw sid (from the JWT) belongs to. */
export async function revokeSessionBySid(sid: string, reason: RevokeReason, now = new Date()) {
  return AuthSession.findOneAndUpdate({ tokenHash: sha256(sid), revokedAt: null }, { $set: { revokedAt: now, revokedReason: reason } }, { projection: { userId: 1 } }).lean();
}

/** The decrypted session cookie, or null. Only the Cookie header is read (no Bearer fallback). */
export async function readSessionToken(req: Request) {
  const cookie = req.headers.get('cookie');
  if (!cookie) return null;
  const token = await getToken({ req: { headers: new Headers({ cookie }) }, secret: requireEnv('AUTH_SECRET'), cookieName: SESSION_COOKIE, salt: SESSION_COOKIE });
  if (!token || typeof token.sid !== 'string' || typeof token.sub !== 'string' || !/^[0-9a-f]{24}$/.test(token.sub)) return null;
  return { sid: token.sid, userId: token.sub };
}

/**
 * The signed-in user behind this request, or null. `touch: false` reads without counting as
 * activity (the session poll), so a screen left open still times out.
 */
export async function getAuthContext(req: Request, opts: { touch?: boolean; now?: Date } = {}): Promise<AuthContext | null> {
  const now = opts.now ?? new Date();
  const t = now.getTime();
  const token = await readSessionToken(req);
  if (!token) return null;
  await connectDb();

  // One round trip: the user is read by the token's `sub` alongside the session, and used only
  // once the session is found to belong to that same user.
  const [session, user] = await Promise.all([
    AuthSession.findOne({ tokenHash: sha256(token.sid) }).lean(),
    User.findById(token.userId).select('name email role status sessionVersion passwordChangedAt passwordBreachedAt').lean(),
  ]);
  if (!session || session.revokedAt || session.expiresAt.getTime() <= t || String(session.userId) !== token.userId) return null;

  if (!user || user.status !== 'active') {
    await revokeSession(session._id, 'user_inactive', now);
    return null;
  }
  if ((user.sessionVersion ?? 0) !== session.sessionVersion) {
    await revokeSession(session._id, 'session_version', now);
    return null;
  }
  const role = user.role as UserRole;
  const idleMs = IDLE_TIMEOUT_MS[role];
  if (t - session.lastSeenAt.getTime() > idleMs) {
    if (await revokeSession(session._id, 'idle', now)) {
      await writeAudit(
        { type: 'user', id: String(user._id), role, sid: String(session._id) },
        { action: 'session.revoke', entity: 'session', entityId: String(session._id), reason: 'idle' },
        { at: now }
      );
    }
    return null;
  }

  let lastSeen = session.lastSeenAt.getTime();
  if (opts.touch !== false && t - lastSeen >= LAST_SEEN_THROTTLE_MS) {
    await AuthSession.updateOne({ _id: session._id, revokedAt: null }, { $set: { lastSeenAt: now } });
    lastSeen = t;
  }

  return {
    user: { id: String(user._id), name: user.name, email: user.email, role, mustChangePassword: Boolean(passwordChangeReasonOf(user)), passwordChangeReason: passwordChangeReasonOf(user) },
    session: { id: String(session._id), expiresAt: session.expiresAt, idleExpiresAt: new Date(lastSeen + idleMs), stepUpAt: session.stepUpAt ?? null },
    ip: getClientIp(req),
    userAgent: getUserAgent(req),
  };
}

/** Name and email for GET /api/me (the actor carries only id and role). */
export async function userProfile(id: string): Promise<{ name: string; email: string } | null> {
  const user = await User.findById(id).select('name email').lean();
  return user ? { name: user.name, email: user.email } : null;
}

export function actorOf(ctx: AuthContext): UserActor {
  return {
    type: 'user',
    id: ctx.user.id,
    role: ctx.user.role,
    sid: ctx.session.id,
    mustChangePassword: ctx.user.mustChangePassword,
    ...(ctx.session.stepUpAt ? { stepUpAt: ctx.session.stepUpAt.getTime() } : {}),
  };
}

/**
 * For server code outside apiRoute (server actions): 401 without a session, 403 (audited) without
 * the permission. Route handlers get the same checks from apiRoute().
 */
export async function requireAuth(req: Request, permission?: Permission): Promise<AuthContext> {
  const ctx = await getAuthContext(req);
  if (!ctx) throw failures.unauthenticated();
  if (permission && !can(ctx.user.role, permission)) {
    await writeAudit(actorOf(ctx), { action: 'access.denied', outcome: 'denied', entity: 'permission', entityId: permission }, { ip: ctx.ip, userAgent: ctx.userAgent });
    throw failures.forbidden([permission]);
  }
  return ctx;
}
