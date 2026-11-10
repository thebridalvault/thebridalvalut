import { inviteUserSchema, sendInviteSchema, updateUserSchema } from '@/validators/user';
import { ApiError } from '../errors';
import type { UserDTO } from '../types';
import type { UsersService } from '../users';
import { mockDb, nextId, notFound, requireAdmin } from './db';
import type { MockUser } from './fixtures';
import { clone, isScenario, paginate, simulate } from './scenario';

const STATUS_ORDER = { active: 0, invited: 1, deactivated: 2 } as const;
const RESET_HOURS = 1;

function toDTO(u: MockUser): UserDTO {
  const { invite, ...rest } = u;
  return clone({ ...rest, ...(invite ? { invite: { purpose: invite.purpose, expiresAt: invite.expiresAt } } : {}) });
}

function issueLink(u: MockUser, purpose: 'invite' | 'reset') {
  const hours = purpose === 'invite' ? mockDb().settings.inviteExpiryHours : RESET_HOURS;
  const token = `${purpose}-${crypto.randomUUID().replace(/-/g, '')}`;
  const expiresAt = new Date(Date.now() + hours * 3_600_000).toISOString();
  u.invite = { purpose, expiresAt, token };
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return { url: `${origin}/${purpose === 'invite' ? 'accept-invite' : 'reset-password'}/${token}`, expiresAt };
}

function find(id: string) {
  const u = mockDb().users.find((x) => x.id === id);
  if (!u) throw notFound('person');
  return u;
}

const activeAdmins = () => mockDb().users.filter((u) => u.role === 'admin' && u.status === 'active');

export const mockUsers: UsersService = {
  async list({ status, role, page, pageSize = 25 } = {}) {
    await simulate();
    await requireAdmin();
    const rows = mockDb()
      .users.filter((u) => (!status || u.status === status) && (!role || u.role === role))
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name))
      .map(toDTO);
    return paginate(rows, page, pageSize);
  },

  async create(input) {
    await simulate();
    await requireAdmin();
    const parsed = inviteUserSchema.safeParse(input);
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED', parsed.error.issues[0]!.message, 400, { issues: parsed.error.issues });
    const db = mockDb();
    if (db.users.some((u) => u.email === parsed.data.email)) {
      throw new ApiError('DUPLICATE_EMAIL', 'Someone with this email is already on the team.', 409);
    }
    const user: MockUser = { id: nextId(1), ...parsed.data, status: 'invited', createdAt: new Date().toISOString() };
    const invite = issueLink(user, 'invite');
    db.users.push(user);
    return { user: toDTO(user), invite };
  },

  async update(id, input) {
    await simulate();
    const actor = await requireAdmin();
    const parsed = updateUserSchema.parse(input);
    const user = find(id);
    const changesAccess = (parsed.role && parsed.role !== user.role) || (parsed.status && parsed.status !== user.status);
    if (changesAccess && user.id === actor.id) {
      throw new ApiError('SELF_CHANGE_NOT_ALLOWED', 'You can’t change your own role or deactivate yourself. Ask another admin.', 409);
    }
    const losesAdmin = user.role === 'admin' && user.status === 'active' && (parsed.role === 'staff' || parsed.status === 'deactivated');
    if (changesAccess && (isScenario('conflict') || (losesAdmin && activeAdmins().length <= 1))) {
      throw new ApiError('LAST_ADMIN', 'The store needs at least one active admin. Make someone else an admin first.', 409);
    }
    if (parsed.status === 'active' && user.status === 'invited') {
      throw new ApiError('INVALID_TRANSITION', 'This person hasn’t accepted their invite yet. Send them a new invite instead.', 409, { from: 'invited', action: 'activate' });
    }
    if (parsed.role) user.role = parsed.role;
    if (parsed.name) user.name = parsed.name;
    if (parsed.status) {
      user.status = parsed.status;
      if (parsed.status === 'deactivated') delete user.invite; // pending links die with the account
    }
    return { user: toDTO(user) };
  },

  async sendInvite(id, input) {
    await simulate();
    await requireAdmin();
    const { purpose } = sendInviteSchema.parse(input);
    const user = find(id);
    if (purpose === 'invite' && user.status !== 'invited') throw new ApiError('INVALID_TRANSITION', 'This person already has an account. Send a password reset link instead.', 409);
    if (purpose === 'reset' && user.status !== 'active') throw new ApiError('INVALID_TRANSITION', 'Only active accounts can reset their password.', 409);
    return issueLink(user, purpose);
  },

  async revokeInvite(id) {
    await simulate();
    await requireAdmin();
    delete find(id).invite;
  },
};

