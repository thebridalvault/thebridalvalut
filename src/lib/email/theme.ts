/*
 * Email colours (D-200). Email clients ignore CSS variables, so the email layout needs literal
 * values: these are copies of src/styles/tokens.css (colour-system.md, FINAL), never new colours.
 * src/lib/email/email.test.ts fails if one drifts from its token.
 */
export const EMAIL_COLOURS = {
  bg: { token: '--surface-muted', value: '#F6F6F6' },
  surface: { token: '--surface', value: '#FFFFFF' },
  border: { token: '--border', value: '#E5E5E5' },
  borderStrong: { token: '--border-strong', value: '#8A8A8A' },
  text: { token: '--text', value: '#0A0A0A' },
  textSecondary: { token: '--text-secondary', value: '#404040' },
  textSubtle: { token: '--text-subtle', value: '#5C5C5C' },
  /** Buttons and the header rule only: white on cherry is 6.0:1. Never body text. */
  cherry: { token: '--cherry', value: '#C4143F' },
  ink: { token: '--ink', value: '#0A0A0A' },
  white: { token: '--surface', value: '#FFFFFF' },
} as const;

export const c = Object.fromEntries(Object.entries(EMAIL_COLOURS).map(([k, v]) => [k, v.value])) as Record<keyof typeof EMAIL_COLOURS, string>;

/** Font stacks: the brand faces where the client has them, then safe fallbacks. */
export const FONT = {
  display: "'Cormorant Garamond', Georgia, 'Times New Roman', serif",
  sans: "Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif",
} as const;
