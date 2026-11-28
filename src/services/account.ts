import type { ChangePasswordInput, StepUpInput } from '@/validators/auth';
import { http } from './http';
import type { DeviceSession } from './types';

/**
 * The signed-in person's own security (B2, /account/security): step-up, password change and
 * signed-in devices.
 */
export interface AccountService {
  /** POST /api/auth/step-up: unlocks sensitive actions on this device for 5 minutes. */
  stepUp(input: StepUpInput): Promise<{ stepUpUntil: string }>;
  /** POST /api/auth/password/change: every other device signs out. */
  changePassword(input: ChangePasswordInput): Promise<void>;
  /** GET /api/me/sessions */
  sessions(): Promise<{ items: DeviceSession[] }>;
  /** DELETE /api/me/sessions/[sid] */
  revokeSession(id: string): Promise<void>;
  /** POST /api/me/sessions/revoke-others */
  revokeOtherSessions(): Promise<{ revoked: number }>;
}

const liveAccount: AccountService = {
  stepUp: (input) => http.post('/api/auth/step-up', input),
  changePassword: (input) => http.post('/api/auth/password/change', input),
  sessions: () => http.get('/api/me/sessions'),
  revokeSession: (id) => http.delete(`/api/me/sessions/${id}`),
  revokeOtherSessions: () => http.post('/api/me/sessions/revoke-others'),
};

export const account: AccountService = liveAccount;
