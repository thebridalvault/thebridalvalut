import { apiRoute } from '@/server/api-route';
import { getAuthContext } from '@/server/guard';
import { sessionDto } from '@/server/session-dto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * GET /api/auth/session (B1): the signed-in user from the database, or 204 when there is none.
 * Polled by SessionProvider every 30 s, so it reads without counting as activity: a POS left
 * alone still reaches its idle timeout.
 */
export const GET = apiRoute({ permission: 'public', auth: 'public' }, async ({ req }) => {
  const ctx = await getAuthContext(req, { touch: false });
  return ctx ? sessionDto(ctx.user, ctx.session.expiresAt, ctx.session.idleExpiresAt) : null;
});
