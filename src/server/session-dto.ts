import 'server-only';
import type { PasswordChangeReason } from '@/lib/auth/types';
import type { UserRole } from '@/validators/user';
import { IDLE_TIMEOUT_MS } from './policy';

/*
 * The Session shape the screens already use (src/lib/auth/types.ts, api-contract §3 B1):
 * `expires` is the earlier of the absolute expiry and the idle cut-off.
 */
export interface SessionDTO {
  /** `mustChangePassword` (D-343, D-361): the screens send the session to /account/security?first=1; `passwordChangeReason` picks the wording. */
  user: { id: string; name: string; email: string; role: UserRole; mustChangePassword: boolean; passwordChangeReason?: PasswordChangeReason };
  expires: string;
}

export function sessionDto(user: { id: string; name: string; email: string; role: UserRole; mustChangePassword: boolean; passwordChangeReason?: PasswordChangeReason }, expiresAt: Date, idleExpiresAt: Date): SessionDTO {
  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role, mustChangePassword: user.mustChangePassword, ...(user.passwordChangeReason ? { passwordChangeReason: user.passwordChangeReason } : {}) },
    expires: new Date(Math.min(expiresAt.getTime(), idleExpiresAt.getTime())).toISOString(),
  };
}

export const idleCutoff = (role: UserRole, from: Date) => new Date(from.getTime() + IDLE_TIMEOUT_MS[role]);
