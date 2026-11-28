import { z } from 'zod';
import { containsEmailName, EMAIL_NAME_MESSAGE, PASSWORD_MAX, PASSWORD_RULES } from './password';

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

/** Any password being checked (not set): a generous cap that only stops megabyte inputs reaching the password hash. */
const currentPassword = z.string().min(1, 'Enter your password.').max(1024, 'That email and password don’t match an active account.');

export const loginSchema = z.object({
  email,
  password: currentPassword,
});

export const setupSchema = z
  .object({
    /** Must equal the SETUP_TOKEN env value (D-02); 32+ characters (env.ts). */
    setupToken: z.string().trim().min(32, 'Enter the setup code from your installer (32 or more characters).').max(256),
    storeName: z.string().trim().min(1, 'Enter the store name.').max(80, 'Use 80 characters or fewer.'),
    name: z.string().trim().min(1, 'Enter your name.').max(80, 'Use 80 characters or fewer.'),
    email,
    password: newPassword,
    confirm: z.string(),
  })
  .refine(confirmMatches, confirmIssue)
  .refine((v) => !containsEmailName(v.password, v.email), { message: EMAIL_NAME_MESSAGE, path: ['password'] });

export const acceptInviteSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter your name.').max(80, 'Use 80 characters or fewer.'),
    password: newPassword,
    confirm: z.string(),
  })
  .refine(confirmMatches, confirmIssue);

export const forgotPasswordSchema = z.object({ email });

/** Public text that lands in an admin's inbox: no links, so the form can't carry phishing. */
const noLinks = (s: string) => !/(:\/\/|www\.|<|>)/i.test(s);
const NO_LINKS = 'Leave out links and angle brackets.';

/** POST /api/access-requests (D-344): someone without an account asks the admins for an invite. */
export const accessRequestSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(80, 'Use 80 characters or fewer.').refine(noLinks, NO_LINKS),
  email,
  message: z.string().trim().max(500, 'Use 500 characters or fewer.').refine(noLinks, NO_LINKS).default(''),
});

export const resetPasswordSchema = z
  .object({
    password: newPassword,
    confirm: z.string(),
  })
  .refine(confirmMatches, confirmIssue);

/** POST /api/invites/[token]/accept: one body for both link kinds; the server checks it matches the token. */
export const acceptTokenSchema = z
  .discriminatedUnion('purpose', [
    z.object({ purpose: z.literal('invite'), name: z.string().trim().min(1, 'Enter your name.').max(80, 'Use 80 characters or fewer.'), password: newPassword, confirm: z.string() }),
    z.object({ purpose: z.literal('reset'), password: newPassword, confirm: z.string() }),
  ])
  .refine(confirmMatches, confirmIssue);

export const tokenPurposeQuerySchema = z.object({ purpose: z.enum(['invite', 'reset']) });

/** POST /api/auth/step-up: the password again. */
export const stepUpSchema = z.object({ password: currentPassword });

/** POST /api/auth/password/change (signed in): every other device signs out. */
export const changePasswordSchema = z
  .object({ currentPassword, password: newPassword, confirm: z.string() })
  .refine(confirmMatches, confirmIssue)
  .refine((v) => v.password !== v.currentPassword, { message: 'Choose a password you haven’t used here.', path: ['password'] });

export type LoginInput = z.infer<typeof loginSchema>;
export type AcceptTokenInput = z.infer<typeof acceptTokenSchema>;
export type StepUpInput = z.infer<typeof stepUpSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type SetupInput = z.infer<typeof setupSchema>;
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type AccessRequestInput = z.input<typeof accessRequestSchema>;
export type AccessRequest = z.output<typeof accessRequestSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
