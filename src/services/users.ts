import type { InviteUserInput, SendInviteInput, UpdateUserInput, UserRole, UserStatus } from '@/validators/user';
import { API_MODE } from './config';
import { http } from './http';
import { lazyService } from './lazy';
import type { InviteLink, PageQuery, Paged, UserDTO } from './types';

/** api-contract.md §3.2 (Admin only). */
export interface UsersService {
  /** GET /api/users */
  list(query?: { status?: UserStatus; role?: UserRole } & PageQuery): Promise<Paged<UserDTO>>;
  /** POST /api/users: creates an invited user and emails the link (D-79: the link is returned once). */
  create(input: InviteUserInput): Promise<{ user: UserDTO; invite: InviteLink }>;
  /** PATCH /api/users/[id]: role, status or name. LAST_ADMIN, SELF_CHANGE_NOT_ALLOWED (D-81). */
  update(id: string, input: UpdateUserInput): Promise<{ user: UserDTO }>;
  /** POST /api/users/[id]/invite: rotates the invite or reset link and emails it. */
  sendInvite(id: string, input: SendInviteInput): Promise<InviteLink>;
  /** DELETE /api/users/[id]/invite: the pending link stops working (D-82). */
  revokeInvite(id: string): Promise<void>;
}

const liveUsers: UsersService = {
  list: (query) => http.get('/api/users', query),
  create: (input) => http.post('/api/users', input),
  update: (id, input) => http.patch(`/api/users/${id}`, input),
  sendInvite: (id, input) => http.post(`/api/users/${id}/invite`, input),
  revokeInvite: (id) => http.delete(`/api/users/${id}/invite`),
};

export const users: UsersService = API_MODE === 'live' ? liveUsers : lazyService(() => import('./mock/users').then((m) => m.mockUsers));
