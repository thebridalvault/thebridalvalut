/*
 * Emails the system sends (D-85, Phase 9 D-200). Metadata only, so the Settings tab stays light;
 * the bodies are in src/lib/email/templates.ts and preview at /admin/settings/emails/[key].
 * Customer messages go on WhatsApp (docs/whatsapp); the customer emails are only the fallback
 * Settings › WhatsApp can turn on. Staff emails are unchanged.
 */
export const EMAIL_TEMPLATES = [
  { key: 'booking-confirmation', name: 'Booking confirmation', when: 'Email fallback only: when the WhatsApp rental bill can’t be sent. Dates, items, what’s paid, deposit and terms.', audience: 'Customer', trigger: 'event' },
  { key: 'pickup-reminder', name: 'Pickup reminder', when: 'Email fallback only: when the WhatsApp pickup reminder can’t be sent.', audience: 'Customer', trigger: 'scheduled' },
  { key: 'return-reminder', name: 'Return reminder', when: 'Email fallback only: when the WhatsApp return reminder can’t be sent.', audience: 'Customer', trigger: 'scheduled' },
  { key: 'overdue-notice', name: 'Overdue notice', when: 'Email fallback only: when a WhatsApp overdue reminder can’t be sent.', audience: 'Customer', trigger: 'scheduled' },
  { key: 'invoice', name: 'Invoice and receipt', when: 'Email fallback only: a bill, receipt or final bill WhatsApp couldn’t send, or one staff email by hand while the fallback is on. Links to the PDF for 7 days.', audience: 'Customer', trigger: 'event' },
  { key: 'booking-cancellation', name: 'Cancellation', when: 'Email fallback only: when the WhatsApp cancellation can’t be sent.', audience: 'Customer', trigger: 'event' },
  { key: 'staff-invite', name: 'Staff invite', when: 'When an admin invites someone to the team.', audience: 'Staff', trigger: 'event' },
  { key: 'password-reset', name: 'Password reset', when: 'When someone asks to reset their password, or an admin sends a link.', audience: 'Staff', trigger: 'event' },
  { key: 'password-changed', name: 'Password changed', when: 'After a password is reset or changed, so a change nobody asked for is noticed.', audience: 'Staff', trigger: 'event' },
  { key: 'access-request', name: 'Access request', when: 'When someone asks for an account on the “How to get access” page. Goes to every active admin.', audience: 'Admin', trigger: 'event' },
  { key: 'new-sign-in', name: 'New sign-in', when: 'When an account signs in from a browser it hasn’t used before.', audience: 'Staff', trigger: 'event' },
] as const;

export type EmailTemplateKey = (typeof EMAIL_TEMPLATES)[number]['key'];

export const isEmailTemplateKey = (key: string): key is EmailTemplateKey => EMAIL_TEMPLATES.some((t) => t.key === key);
