import 'server-only';
import { principalOf, type Actor, type UserActor } from './actor';
import type { AuditEntry } from './audit';
import { failures } from './errors';
import { can, type Permission } from './permissions';

/*
 * A second permission a handler needs on top of its route's one, decided by the input: the
 * upload kind, or a product PATCH that does more than set out of service. A refusal is audited
 * as `access.denied`, like apiRoute's own check.
 */
export async function demand(ctx: { actor: Actor; req: Request; audit: (entry: AuditEntry) => Promise<void> }, permission: Permission): Promise<void> {
  if (can(principalOf(ctx.actor), permission)) return;
  await ctx.audit({ action: 'access.denied', outcome: 'denied', entity: 'permission', entityId: permission, meta: { method: ctx.req.method, route: new URL(ctx.req.url).pathname } });
  throw failures.forbidden([permission]);
}

export const holds = (actor: Actor, permission: Permission) => can(principalOf(actor), permission);

/** The signed-in user on a `session` route (apiRoute already refused anyone else). */
export function userOf(actor: Actor): UserActor {
  if (actor.type !== 'user') throw failures.unauthenticated();
  return actor;
}
