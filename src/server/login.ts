import 'server-only';
import { CredentialsSignin } from '@auth/core/errors';
import { AuthSession } from '@/models/AuthSession';
import { User } from '@/models/User';
import { loginSchema } from '@/validators/auth';
import type { PasswordChangeReason } from '@/lib/auth/types';
import type { UserRole } from '@/validators/user';
import { ANONYMOUS, type Actor } from './actor';
import { writeAudit } from './audit';
import { env } from './env';
import { pepperHash, randomToken, sha256 } from './crypto';
import { burnPasswordCheck, hashPassword, needsRehash, verifyPassword } from './password';
import { LOCKOUT_MS, LOCKOUT_THRESHOLD, LOGIN_EMAIL_LIMIT, LOGIN_IP_LIMIT, passwordChangeReasonOf, SESSION_MAX_AGE_SEC } from './policy';
import { isPwnedPassword } from './breached';
import { clear, hit } from './rate-limit';
import { log } from './log';
import { noteSignInDevice } from './notifications';

/*
 * The Credentials provider's authorize() (docs/backend/security.md §9). Every failure looks the
 * same from outside: unknown email, wrong password, invited or deactivated account all return null
 * (→ 401 INVALID_CREDENTIALS) after the same bcrypt work; throttles and locks throw
 * TooManyAttempts (→ 429 RATE_LIMITED). Order:
 *   a. parse  b. rate limit (hashed email, IP)  c. find user  d. lock  e. verify password
 *   f. active only  g. reset counters, re-hash if needed, create the AuthSession, audit.
 * There is no second factor: a first sign-in on a password someone else set (passwordChangedAt
 * empty) is signed in with `mustChangePassword`, and the guards allow nothing but changing it (D-343).
 */

/** Auth.js error code for every throttle or lock; the route maps it to RATE_LIMITED. */
export class TooManyAttempts extends CredentialsSignin {
  code = 'too_many_attempts';
  constructor(readonly retryAfterSec: number) {
    super();
  }
}

export interface LoginMeta {
  ip: string;
  userAgent?: string;
  requestId?: string;
  now?: Date;
}

export interface AuthorizedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  /** First sign-in on a password nobody has changed yet (D-343), or a password found in a breach (D-361). */
  mustChangePassword: boolean;
  passwordChangeReason?: PasswordChangeReason;
  /** The raw session id for the JWT; only its hash is stored. */
  sid: string;
  expiresAt: Date;
}

export async function authorizeCredentials(raw: unknown, meta: LoginMeta): Promise<AuthorizedUser | null> {
  const now = meta.now ?? new Date();
  const t = now.getTime();

  // a. Malformed input is just another failed sign-in from outside.
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { email, password } = parsed.data;
  const emailKey = pepperHash(email);

  const audit = (actor: Actor, action: string, outcome: 'success' | 'failure' | 'denied', entityId?: string, reason?: string) => {
    // B8: the login-failure and lockout alerts count these lines (no email, only the reason).
    if (outcome !== 'success') log('warn', action === 'user.login.locked' ? 'auth.account_locked' : 'auth.login_failed', { outcome, reason, userId: entityId });
    return writeAudit(actor, { action, outcome, entity: 'user', entityId, reason, meta: { emailKey } }, { at: now, ip: meta.ip, userAgent: meta.userAgent, requestId: meta.requestId });
  };

  // Local development never pauses sign-in (no throttle, no lock); production and tests keep both.
  const throttled = env().NODE_ENV !== 'development';

  // b. Throttle per email (hashed in the key) and per IP; every attempt counts.
  const [byEmail, byIp] = throttled ? await Promise.all([hit(LOGIN_EMAIL_LIMIT, email, meta.now?.getTime()), hit(LOGIN_IP_LIMIT, meta.ip, meta.now?.getTime())]) : [{ allowed: true, retryAfterSec: 0 }, { allowed: true, retryAfterSec: 0 }];
  if (!byEmail.allowed || !byIp.allowed) {
    await audit(ANONYMOUS, 'user.login', 'denied', undefined, byEmail.allowed ? 'ip_rate_limited' : 'email_rate_limited');
    throw new TooManyAttempts(Math.max(byEmail.allowed ? 0 : byEmail.retryAfterSec, byIp.allowed ? 0 : byIp.retryAfterSec));
  }

  // c. Unknown email, or an invite not yet accepted: same work as a wrong password.
  const user = await User.findOne({ email }).select('+passwordHash').lean();
  if (!user?.passwordHash) {
    await burnPasswordCheck(password);
    await audit(ANONYMOUS, 'user.login', 'failure', user ? String(user._id) : undefined, user ? 'no_password' : 'unknown_email');
    return null;
  }
  const userId = String(user._id);
  const actor: Actor = { type: 'user', id: userId, role: user.role, sid: '' };

  // d. Locked: refuse even the right password until the lock ends.
  if (throttled && user.lockedUntil && user.lockedUntil.getTime() > t) {
    await burnPasswordCheck(password);
    await audit(actor, 'user.login', 'denied', userId, 'locked');
    throw new TooManyAttempts(Math.ceil((user.lockedUntil.getTime() - t) / 1000));
  }

  // Counts one failure atomically; the threshold-th consecutive failure starts the lock.
  const countFailure = async (reason: string) => {
    const after = await User.findOneAndUpdate(
      { _id: user._id },
      [
        {
          $set: {
            failedLoginCount: { $cond: [{ $gte: [{ $add: ['$failedLoginCount', 1] }, LOCKOUT_THRESHOLD] }, 0, { $add: ['$failedLoginCount', 1] }] },
            lockedUntil: { $cond: [{ $gte: [{ $add: ['$failedLoginCount', 1] }, LOCKOUT_THRESHOLD] }, new Date(t + LOCKOUT_MS), '$lockedUntil'] },
          },
        },
      ],
      { returnDocument: 'after', projection: { lockedUntil: 1 }, updatePipeline: true }
    ).lean();
    const lockedNow = after?.lockedUntil?.getTime() === t + LOCKOUT_MS;
    await audit(actor, lockedNow ? 'user.login.locked' : 'user.login', 'failure', userId, reason);
  };

  // e. Wrong password.
  if (!(await verifyPassword(user.passwordHash, password))) {
    if (throttled) await countFailure('wrong_password');
    else await audit(actor, 'user.login', 'failure', userId, 'wrong_password');
    return null;
  }

  // f. Right password on an account that can't sign in: the same generic failure.
  if (user.status !== 'active') {
    await audit(actor, 'user.login', 'denied', userId, `status_${user.status}`);
    return null;
  }

  // g. Signed in. A right password that has since turned up in a breach must be changed first (ASVS 2.1.7, D-361).
  // A shorter wait than when setting a password: an outage must not slow every sign-in (it fails open, D-361).
  const breached = Boolean(user.passwordBreachedAt) || (await isPwnedPassword(password, { timeoutMs: 1_500 }));
  const sid = randomToken(32);
  const expiresAt = new Date(t + SESSION_MAX_AGE_SEC * 1000);
  const ipHash = meta.ip !== 'unknown' ? pepperHash(meta.ip) : undefined;
  const session = await AuthSession.create({ tokenHash: sha256(sid), userId: user._id, sessionVersion: user.sessionVersion ?? 0, lastSeenAt: now, userAgent: meta.userAgent, ipHash, expiresAt });
  const $set: Record<string, unknown> = { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now, lastLoginIpHash: ipHash };
  if (needsRehash(user.passwordHash)) $set.passwordHash = await hashPassword(password);
  if (breached && !user.passwordBreachedAt) $set.passwordBreachedAt = now;
  await User.updateOne({ _id: user._id }, { $set });
  if (breached && !user.passwordBreachedAt) await audit(actor, 'user.password.breached', 'success', userId);
  await clear(LOGIN_EMAIL_LIMIT, email, meta.now?.getTime());
  await audit({ ...actor, sid: String(session._id) } as Actor, 'user.login', 'success', userId);
  // D-340: a security alert when this browser and system are new to the account; never blocks the sign-in.
  await noteSignInDevice(userId, meta.userAgent).catch((e: unknown) => log('error', 'signin_device.failed', { error: e instanceof Error ? e.name : 'unknown' }));

  const passwordChangeReason = passwordChangeReasonOf({ passwordChangedAt: user.passwordChangedAt, passwordBreachedAt: breached ? now : null });
  return { id: userId, name: user.name, email: user.email, role: user.role, mustChangePassword: Boolean(passwordChangeReason), passwordChangeReason, sid, expiresAt };
}
