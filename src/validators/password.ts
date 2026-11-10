/*
 * Password policy, shared by the client (inline rules, strength meter) and the future
 * API (Zod). One list of rules so the UI can never disagree with the server.
 */

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

/*
 * Common passwords and the base words people decorate ("Password123!"). A password is
 * blocked if it matches exactly, or if its letters alone match a base word.
 * Store-specific words are included because staff reach for them first.
 */
const COMMON = new Set([
  '123456', '123456789', '12345678', '1234567890', '111111', '000000', '123123', '654321',
  'qwerty123', 'qwertyuiop', '1q2w3e4r', 'password1', 'password123', 'p@ssw0rd', 'passw0rd',
  'iloveyou1', 'welcome123', 'letmein123', 'admin123', 'changeme123',
]);
const BASE_WORDS = new Set([
  'password', 'passwort', 'qwerty', 'qwertyuiop', 'asdfgh', 'zxcvbn', 'letmein', 'welcome', 'admin',
  'administrator', 'iloveyou', 'sunshine', 'princess', 'football', 'baseball', 'dragon', 'monkey',
  'shadow', 'master', 'superman', 'batman', 'trustno', 'starwars', 'whatever', 'freedom', 'login',
  'changeme', 'secret', 'abc', 'abcdef', 'abcdefgh', 'test', 'guest', 'default', 'summer', 'winter',
  'spring', 'autumn', 'bride', 'bridal', 'wedding', 'vault', 'bridalvault', 'thebridalvault',
  'boutique', 'dress', 'gown', 'staff', 'manager', 'owner',
]);

export function isCommonPassword(pw: string): boolean {
  const lower = pw.toLowerCase();
  if (COMMON.has(lower)) return true;
  const letters = lower.replace(/[^a-z]/g, '');
  return letters.length > 0 && BASE_WORDS.has(letters);
}

export interface PasswordRule {
  id: 'length' | 'case' | 'digitOrSymbol' | 'notCommon';
  label: string;
  test: (pw: string) => boolean;
}

export const PASSWORD_RULES: PasswordRule[] = [
  { id: 'length', label: `At least ${PASSWORD_MIN} characters`, test: (pw) => pw.length >= PASSWORD_MIN },
  { id: 'case', label: 'Upper and lower case letters', test: (pw) => /[a-z]/.test(pw) && /[A-Z]/.test(pw) },
  { id: 'digitOrSymbol', label: 'At least one number or symbol', test: (pw) => /[\d\W_]/.test(pw) },
  { id: 'notCommon', label: 'Not a common or easily guessed password', test: (pw) => pw.length > 0 && !isCommonPassword(pw) },
];

export type PasswordStrength = 0 | 1 | 2 | 3 | 4;

/**
 * 0 empty/too weak … 4 very strong. Meeting every rule gives at least 3 ("Strong");
 * length and variety beyond the minimum earn the 4th step.
 */
export function passwordStrength(pw: string): PasswordStrength {
  if (!pw) return 0;
  const met = PASSWORD_RULES.filter((r) => r.test(pw)).length;
  if (met < PASSWORD_RULES.length) return met <= 1 ? 0 : met === 2 ? 1 : 2;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(pw)).length;
  return pw.length >= 16 && classes >= 3 ? 4 : 3;
}

export const STRENGTH_LABEL: Record<PasswordStrength, string> = {
  0: 'Too weak',
  1: 'Weak',
  2: 'Fair',
  3: 'Strong',
  4: 'Very strong',
};
