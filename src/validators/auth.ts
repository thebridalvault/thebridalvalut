import { z } from 'zod';
import { PASSWORD_MAX, PASSWORD_RULES } from './password';

/*
 * Auth request schemas, shared by the screens (react-hook-form) and the future API
 * route handlers (api-contract.md §3.1 and §4). Types come from z.infer, never models.
 */

const email = z.string().trim().toLowerCase().pipe(z.email('Enter an email like name@example.com.'));

/** New-password field: every rule in PASSWORD_RULES, reported one at a time. */
export const newPassword = z
  .string()
  .max(PASSWORD_MAX, `Use ${PASSWORD_MAX} characters or fewer.`)
  .superRefine((pw, ctx) => {
    const failed = PASSWORD_RULES.find((r) => !r.test(pw));
    if (failed) ctx.addIssue({ code: 'custom', message: `Password needs: ${failed.label.toLowerCase()}.` });
  });

const confirmMatches = <T extends { password: string; confirm: string }>(v: T) => v.password === v.confirm;
const confirmIssue = { message: 'Passwords don’t match.', path: ['confirm'] };

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password.'),
});

export const setupSchema = z
  .object({
    /** Must equal the SETUP_TOKEN env value (D-02). */
    setupToken: z.string().trim().min(16, 'Enter the 16+ character setup code from your installer.'),
    storeName: z.string().trim().min(1, 'Enter the store name.').max(80, 'Use 80 characters or fewer.'),
    name: z.string().trim().min(1, 'Enter your name.').max(80, 'Use 80 characters or fewer.'),
    email,
    password: newPassword,
    confirm: z.string(),
  })
  .refine(confirmMatches, confirmIssue);

export const acceptInviteSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter your name.').max(80, 'Use 80 characters or fewer.'),
    password: newPassword,
    confirm: z.string(),
  })
  .refine(confirmMatches, confirmIssue);

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z
  .object({
    password: newPassword,
    confirm: z.string(),
  })
  .refine(confirmMatches, confirmIssue);

export type LoginInput = z.infer<typeof loginSchema>;
export type SetupInput = z.infer<typeof setupSchema>;
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
