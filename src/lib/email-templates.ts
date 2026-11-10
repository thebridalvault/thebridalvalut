/*
 * Emails the system sends (OQ-35: no reminders in v1). Template bodies and previews
 * arrive in Phase 9 at /admin/settings/emails/[key] (D-85).
 */
export const EMAIL_TEMPLATES = [
  { key: 'invoice', name: 'Invoice and receipt', when: 'After a sale or booking, when the customer has an email address.', audience: 'Customer' },
  { key: 'booking-confirmation', name: 'Booking confirmation', when: 'When a rental is booked: dates, items, deposit and terms.', audience: 'Customer' },
  { key: 'booking-cancellation', name: 'Cancellation', when: 'When a booking is cancelled, with any refund.', audience: 'Customer' },
  { key: 'staff-invite', name: 'Staff invite', when: 'When an admin invites someone to the team.', audience: 'Staff' },
  { key: 'password-reset', name: 'Password reset', when: 'When someone asks to reset their password, or an admin sends a link.', audience: 'Staff' },
] as const;

export type EmailTemplateKey = (typeof EMAIL_TEMPLATES)[number]['key'];
