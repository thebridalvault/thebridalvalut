import type { InviteUserInput, SendInviteInput, UpdateUserInput, UserRole, UserStatus } from '@/validators/user';
import { http } from './http';
import type { InviteLink, PageQuery, Paged, StaffDirectoryEntry, UserDTO } from './types';

/** api-contract.md §3.2 (Admin only, except the directory). */
export interface UsersService {
  /** GET /api/users/directory (Staff and Admin, D-208): active team members, id, name and role only. */
  directory(): Promise<{ users: StaffDirectoryEntry[] }>;
  /** GET /api/users */
  list(query?: { status?: UserStatus; role?: UserRole } & PageQuery): Promise<Paged<UserDTO>>;
  /** POST /api/users: creates an invited user, emails the link and sends it on WhatsApp (D-79: the link is returned once; D-320). */
  create(input: InviteUserInput): Promise<{ user: UserDTO; invite: InviteLink }>;
  /** PATCH /api/users/[id]: role, status or name. LAST_ADMIN, SELF_CHANGE_NOT_ALLOWED (D-81). */
  update(id: string, input: UpdateUserInput): Promise<{ user: UserDTO }>;
  /** POST /api/users/[id]/invite: rotates the invite or reset link and emails it (an invite also goes on WhatsApp). */
  sendInvite(id: string, input: SendInviteInput): Promise<InviteLink>;
  /** DELETE /api/users/[id] (step-up, D-321): removes an invite, or erases a former team member's details. */
  remove(id: string): Promise<void>;
  /** DELETE /api/users/[id]/invite: the pending link stops working (D-82). */
  revokeInvite(id: string): Promise<void>;
  /** POST /api/users/[id]/unlock (B2): ends a sign-in lock after too many wrong passwords. */
  unlock(id: string): Promise<{ user: UserDTO }>;
  /** POST /api/users/[id]/sign-out (B2): every session of that person ends. */
  signOutEverywhere(id: string): Promise<{ revoked: number }>;
}

const liveUsers: UsersService = {
  directory: () => http.get('/api/users/directory'),
  list: (query) => http.get('/api/users', query),
  create: (input) => http.post('/api/users', input),
  update: (id, input) => http.patch(`/api/users/${id}`, input),
  sendInvite: (id, input) => http.post(`/api/users/${id}/invite`, input),
  remove: (id) => http.delete(`/api/users/${id}`),
  revokeInvite: (id) => http.delete(`/api/users/${id}/invite`),
  unlock: (id) => http.post(`/api/users/${id}/unlock`),
  signOutEverywhere: (id) => http.post(`/api/users/${id}/sign-out`),
};

export const users: UsersService = liveUsers;
