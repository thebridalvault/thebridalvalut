import 'server-only';
import type { UserRole } from '@/validators/user';
import type { Principal } from './permissions';

/*
 * Who is making a request, resolved by apiRoute() from the database, never from the client.
 * Sessions come from Auth.js (B1 registers the resolver); devices from the tbv_device cookie.
 */

export interface UserActor {
  type: 'user';
  id: string;
  role: UserRole;
  /** AuthSession `_id` (D-233): the public handle, never the cookie's secret sid. */
  sid: string;
  /** First sign-in on a password nobody has changed yet: only session:self routes until they change it (D-343). */
  mustChangePassword?: boolean;
  /** Epoch ms of the last step-up (D-232). */
  stepUpAt?: number;
}

export interface DeviceActor {
  type: 'device';
  id: string;
}

export interface CronActor {
  type: 'cron';
}

/** Meta's WhatsApp webhook, after its signature checked out (apiRoute auth: 'webhook'). */
export interface WebhookActor {
  type: 'webhook';
}

export interface AnonymousActor {
  type: 'anonymous';
}

export type Actor = UserActor | DeviceActor | CronActor | WebhookActor | AnonymousActor;

export const ANONYMOUS: AnonymousActor = { type: 'anonymous' };

export function principalOf(actor: Actor): Principal {
  switch (actor.type) {
    case 'user':
      return actor.role;
    case 'device':
      return 'device';
    case 'cron':
      return 'cron';
    case 'webhook':
      return 'webhook';
    default:
      return 'anonymous';
  }
}

/** For AuditLog.actorType / actorId. */
export function auditActor(actor: Actor): { actorType: 'user' | 'device' | 'system' | 'anonymous'; actorId?: string } {
  if (actor.type === 'user' || actor.type === 'device') return { actorType: actor.type, actorId: actor.id };
  return { actorType: actor.type === 'anonymous' ? 'anonymous' : 'system' };
}
