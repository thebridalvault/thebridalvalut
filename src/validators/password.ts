/*
 * Password policy, shared by the client (inline rules, strength meter) and the API (Zod).
 * One list of rules so the UI can never disagree with the server. Owner's rule (D-346): at least
 * 12 characters (ASVS 2.1.1, D-366; was 8) with a capital letter, a number and a special character.
 */

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

/**
 * True when the password contains the email's name part (`meera.k@…` → "meera.k", "meera"),
 * the first thing an attacker who knows the address tries. Pieces shorter than 4 letters are ignored.
 */
export function containsEmailName(pw: string, email: string): boolean {
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  const lower = pw.toLowerCase();
  const pieces = [local, ...local.split(/[._+-]+/)].filter((p) => p.length >= 4);
  return pieces.some((p) => lower.includes(p));
}

export const EMAIL_NAME_MESSAGE = 'Don’t use the name part of your email in your password.';

export interface PasswordRule {
  id: 'length' | 'uppercase' | 'number' | 'special';
  label: string;
  /** Short form for the inline hint under the field. */
  hint: string;
  test: (pw: string) => boolean;
}

export const PASSWORD_RULES: PasswordRule[] = [
  { id: 'length', label: `At least ${PASSWORD_MIN} characters`, hint: `${PASSWORD_MIN}+ characters`, test: (pw) => pw.length >= PASSWORD_MIN },
  { id: 'uppercase', label: 'A capital letter', hint: 'Capital letter', test: (pw) => /[A-Z]/.test(pw) },
  { id: 'number', label: 'A number', hint: 'Number', test: (pw) => /\d/.test(pw) },
  { id: 'special', label: 'A special character', hint: 'Special character', test: (pw) => /[^A-Za-z0-9\s]/.test(pw) },
];

export type PasswordStrength = 0 | 1 | 2 | 3 | 4;

/**
 * 0 empty/too weak … 4 very strong. Meeting every rule gives at least 3 ("Strong");
 * 16 characters or more earns the 4th step.
 */
export function passwordStrength(pw: string): PasswordStrength {
  if (!pw) return 0;
  const met = PASSWORD_RULES.filter((r) => r.test(pw)).length;
  if (met < PASSWORD_RULES.length) return met >= 3 ? 2 : met === 2 ? 1 : 0;
  return pw.length >= 16 ? 4 : 3;
}

export const STRENGTH_LABEL: Record<PasswordStrength, string> = {
  0: 'Too weak',
  1: 'Weak',
  2: 'Fair',
  3: 'Strong',
  4: 'Very strong',
};
