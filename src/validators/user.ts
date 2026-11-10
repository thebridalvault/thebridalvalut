import { z } from 'zod';

/* Staff management (api-contract.md §3.2, §4). Shared by the invite form and the future API. */

export const ROLES = ['admin', 'staff'] as const;
export const USER_STATUSES = ['invited', 'active', 'deactivated'] as const;

export const inviteUserSchema = z.object({
  name: z.string().trim().min(1, 'Enter their name.').max(80, 'Use 80 characters or fewer.'),
  email: z.string().trim().toLowerCase().pipe(z.email('Enter an email like name@example.com.')),
  role: z.enum(ROLES),
});

export const updateUserSchema = z.object({
  role: z.enum(ROLES).optional(),
  status: z.enum(['active', 'deactivated']).optional(),
  name: z.string().trim().min(1).max(80).optional(),
});

export const sendInviteSchema = z.object({ purpose: z.enum(['invite', 'reset']) });

export type InviteUserInput = z.infer<typeof inviteUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type SendInviteInput = z.infer<typeof sendInviteSchema>;
export type UserRole = (typeof ROLES)[number];
export type UserStatus = (typeof USER_STATUSES)[number];
