import { CredentialsSignin } from '@auth/core/errors';
import { signInWithPassword } from '@/auth';
import { apiRoute } from '@/server/api-route';
import { ApiFailure, failures } from '@/server/errors';
import { TooManyAttempts } from '@/server/login';
import { idleCutoff, sessionDto } from '@/server/session-dto';
import { loginSchema } from '@/validators/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/auth/login (B1, D-230). Wraps the Auth.js Credentials sign-in so failures use the
 * standard envelope: one generic 401 for every wrong combination, 429 + Retry-After for throttles
 * and locks. Rate limits and the lockout live in authorize() (src/server/login.ts). One step only:
 * a first sign-in comes back with `mustChangePassword` (D-343).
 */
export const POST = apiRoute({ permission: 'public', auth: 'public', body: loginSchema }, async ({ req, body, requestId }) => {
  try {
    const { user, setCookies } = await signInWithPassword(req, body, requestId);
    const res = Response.json({ session: sessionDto(user, user.expiresAt, idleCutoff(user.role, new Date())) });
    for (const c of setCookies) res.headers.append('set-cookie', c);
    return res;
  } catch (e) {
    if (e instanceof TooManyAttempts) throw failures.rateLimited(e.retryAfterSec);
    if (e instanceof CredentialsSignin) throw new ApiFailure('INVALID_CREDENTIALS', 'That email and password don’t match an active account.');
    throw e;
  }
});
