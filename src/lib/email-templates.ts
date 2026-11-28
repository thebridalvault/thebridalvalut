/*
 * Emails the system sends (D-85, Phase 9 D-200). Metadata only, so the Settings tab stays light;
 * the bodies are in src/lib/email/templates.ts and preview at /admin/settings/emails/[key].
 * The Phase 9 brief adds the reminders (supersedes OQ-35's "no reminders in v1"); when the
 * scheduled ones go out is in `when` and in api-contract §3.10.
 */
export const EMAIL_TEMPLATES = [
  { key: 'booking-confirmation', name: 'Booking confirmation', when: 'When a rental is booked: dates, items, what’s paid, deposit and terms.', audience: 'Customer', trigger: 'event' },
  { key: 'pickup-reminder', name: 'Pickup reminder', when: 'Two days before the pickup date, for bookings still reserved.', audience: 'Customer', trigger: 'scheduled' },
  { key: 'return-reminder', name: 'Return reminder', when: 'The day before the return date, while the items are out.', audience: 'Customer', trigger: 'scheduled' },
  { key: 'overdue-notice', name: 'Overdue notice', when: 'The day after the return date, if the items haven’t come back.', audience: 'Customer', trigger: 'scheduled' },
  { key: 'thank-you', name: 'Thank you and review request', when: 'The day after a booking is returned, or after a sale.', audience: 'Customer', trigger: 'scheduled' },
  { key: 'invoice', name: 'Invoice and receipt', when: 'When staff email an invoice, receipt or booking slip from the POS or a booking. The email links to the PDF for 7 days.', audience: 'Customer', trigger: 'event' },
  { key: 'booking-cancellation', name: 'Cancellation', when: 'When a booking is cancelled, with any refund.', audience: 'Customer', trigger: 'event' },
  { key: 'staff-invite', name: 'Staff invite', when: 'When an admin invites someone to the team.', audience: 'Staff', trigger: 'event' },
  { key: 'password-reset', name: 'Password reset', when: 'When someone asks to reset their password, or an admin sends a link.', audience: 'Staff', trigger: 'event' },
  { key: 'password-changed', name: 'Password changed', when: 'After a password is reset or changed, so a change nobody asked for is noticed.', audience: 'Staff', trigger: 'event' },
  { key: 'access-request', name: 'Access request', when: 'When someone asks for an account on the “How to get access” page. Goes to every active admin.', audience: 'Admin', trigger: 'event' },
  { key: 'new-sign-in', name: 'New sign-in', when: 'When an account signs in from a browser it hasn’t used before.', audience: 'Staff', trigger: 'event' },
] as const;

export type EmailTemplateKey = (typeof EMAIL_TEMPLATES)[number]['key'];

export const isEmailTemplateKey = (key: string): key is EmailTemplateKey => EMAIL_TEMPLATES.some((t) => t.key === key);
