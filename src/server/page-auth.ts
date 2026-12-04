import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { connectDb } from './db';
import { getAuthContext, type AuthContext } from './guard';
import { traced } from './log';
import { can, PASSWORD_CHANGE_EXEMPT, type Permission } from './permissions';
import { resolveDevice } from './session';
import { sessionDto, type SessionDTO } from './session-dto';

/*
 * Server-side page guard (api-contract §1.2, D-234), called first in every protected layout and
 * page. This is the security boundary for pages; the proxy (src/proxy.ts) only routes.
 */

/** The proxy passes the requested path (and query) on so a redirect to /login can come back. */
export const PATH_HEADER = 'x-tbv-path';

async function currentRequest(): Promise<{ req: Request; path: string | null }> {
  const h = await headers();
  const proto = h.get('x-forwarded-proto') ?? 'https';
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost';
  const path = h.get(PATH_HEADER);
  return { req: new Request(`${proto}://${host}/`, { headers: h }), path: path?.startsWith('/') ? path : null };
}

/** One database check per request, shared by the layout and the page. */
const currentContext = cache(async () => {
  await connectDb();
  const { req, path } = await currentRequest();
  return { ctx: await traced(`page.auth ${path?.split('?')[0] ?? ''}`, () => getAuthContext(req)), req, path };
});

/**
 * Redirects unless the signed-in user holds every permission listed:
 *   no session → /login?next=…&reason=session-expired; missing permission → /unauthorized;
 *   a first sign-in that hasn't changed its password yet → /account/security?first=1 (D-343).
 */
export async function requirePageAuth(permission: Permission | Permission[]): Promise<AuthContext> {
  const { ctx, path } = await currentContext();
  if (!ctx) redirect(`/login?${new URLSearchParams({ ...(path ? { next: path } : {}), reason: 'session-expired' })}`);
  const needed = Array.isArray(permission) ? permission : [permission];
  if (ctx.user.mustChangePassword && needed.some((p) => !PASSWORD_CHANGE_EXEMPT.has(p))) redirect('/account/security?first=1');
  if (!needed.every((p) => can(ctx.user.role, p))) redirect(`/unauthorized${path ? `?${new URLSearchParams({ from: path.split('?')[0]! })}` : ''}`);
  return ctx;
}

/** The areas whose layouts check the session anyway (requirePageAuth, requireDeviceOrAdmin). */
const CHECKED_AREAS = /^\/(admin|pos|account|kiosk)(\/|\?|$)/;

/**
 * The session for the root layout to hand SessionProvider, so the client doesn't fetch it before
 * showing role-dependent UI (docs/performance). Only where the page's layout checks the session
 * anyway: the same cached check, so no extra database reads. Undefined elsewhere (the client asks).
 */
export async function pageSession(): Promise<SessionDTO | null | undefined> {
  const path = (await headers()).get(PATH_HEADER);
  if (!path || !CHECKED_AREAS.test(path)) return undefined;
  const { ctx } = await currentContext();
  return ctx ? sessionDto(ctx.user, ctx.session.expiresAt, ctx.session.idleExpiresAt) : null;
}

/** Kiosk layouts: a paired device or an Admin previewing (D-04), else pairing. */
export async function requireDeviceOrAdmin(): Promise<void> {
  const { ctx, req } = await currentContext();
  if (ctx && can(ctx.user.role, 'kiosk:read')) return;
  if (await resolveDevice(req)) return;
  redirect('/kiosk/pair');
}
