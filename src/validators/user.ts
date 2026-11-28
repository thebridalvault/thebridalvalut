import { z } from 'zod';
import { Page } from './common';

/* Staff management (api-contract.md §3.2, §4). Shared by the invite form and the future API. */

export const ROLES = ['admin', 'staff'] as const;
export const USER_STATUSES = ['invited', 'active', 'deactivated'] as const;

/**
 * A staff mobile number with its country code (D-322; the invite also goes out on WhatsApp, which
 * needs the full international number): a leading +, then 8 to 15 digits; spaces, dashes and
 * brackets allowed. Stored with single spaces, as typed.
 */
export const staffPhoneSchema = z
  .string()
  .trim()
  .min(1, 'Enter their mobile number.')
  .refine((v) => /^\+[\d\s()-]+$/.test(v), 'Start with + and the country code, like +91 98201 23456.')
  .refine((v) => v.replace(/\D/g, '').length >= 8 && v.replace(/\D/g, '').length <= 15, 'Enter a number with 8 to 15 digits, including the country code.')
  .transform((v) => v.replace(/\s+/g, ' '));

export const inviteUserSchema = z.object({
  name: z.string().trim().min(1, 'Enter their name.').max(80, 'Use 80 characters or fewer.'),
  email: z.string().trim().toLowerCase().pipe(z.email('Enter an email like name@example.com.')),
  phone: staffPhoneSchema,
  role: z.enum(ROLES),
});

export const updateUserSchema = z.object({
  role: z.enum(ROLES).optional(),
  status: z.enum(['active', 'deactivated']).optional(),
  name: z.string().trim().min(1).max(80).optional(),
});

/** GET /api/users */
export const userListQuerySchema = Page.extend({ status: z.enum(USER_STATUSES).optional(), role: z.enum(ROLES).optional() });

export const sendInviteSchema = z.object({ purpose: z.enum(['invite', 'reset']) });

export type InviteUserInput = z.infer<typeof inviteUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type UserListQuery = z.infer<typeof userListQuerySchema>;
export type SendInviteInput = z.infer<typeof sendInviteSchema>;
export type UserRole = (typeof ROLES)[number];
export type UserStatus = (typeof USER_STATUSES)[number];
