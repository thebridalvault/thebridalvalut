import { signOutSession } from '@/auth';
import { apiRoute } from '@/server/api-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * POST /api/auth/signout (B1). Public on purpose (D-259): a stale or expired cookie is still
 * cleared. When the cookie holds a live session, Auth.js's signOut event revokes its AuthSession
 * and audits `session.revoke`. Same-origin only, like every POST.
 */
export const POST = apiRoute({ permission: 'public', auth: 'public' }, async ({ req, requestId }) => {
  const setCookies = await signOutSession(req, requestId);
  const res = new Response(null, { status: 204 });
  for (const c of setCookies) res.headers.append('set-cookie', c);
  return res;
});
