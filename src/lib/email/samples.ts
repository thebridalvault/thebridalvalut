import { addDays, type IsoDay } from '../day';
import type { EmailTemplateKey } from '../email-templates';
import type { EmailData, LateFeeWords } from './templates';

/*
 * Sample data for the email previews (AD-13, D-200): realistic, made up, dated around the
 * store's today so the wording reads right. Money is minor units in the store currency.
 * `lateFee` and `reviewUrl` come from the real settings when the preview passes them.
 */
export function sampleEmailData(today: IsoDay, { lateFee, reviewUrl, origin }: { lateFee: LateFeeWords; reviewUrl?: string; origin: string }): { [K in EmailTemplateKey]: EmailData[K] } {
  const start = addDays(today, 2);
  /** The same two pieces, rented from `from` to `to` days from today. */
  const rented = (from: number, to: number) => [
    { name: 'Ruby Zardozi Bridal Lehenga', qty: 1, mode: 'rent' as const, startDate: addDays(today, from), endDate: addDays(today, to) },
    { name: 'Kundan Choker Set', qty: 1, mode: 'rent' as const, startDate: addDays(today, from), endDate: addDays(today, to) },
  ];
  const items = rented(2, 4);
  const at = (days: number) => new Date(Date.parse(`${addDays(today, days)}T06:30:00Z`)).toISOString();
  return {
    'booking-confirmation': { customerName: 'Ananya Sharma', bookingNumber: 'BK-2026-000142', items, rentTotal: 5_250_000, paid: 2_000_000, balanceDue: 3_250_000, balanceWhen: 'by return', depositDue: 2_500_000, depositPaid: 0, termsVersion: 3 },
    'pickup-reminder': { customerName: 'Ananya Sharma', bookingNumber: 'BK-2026-000142', pickupDate: start, items, balanceDue: 3_250_000, balanceWhen: 'by return', depositDue: 2_500_000 },
    'return-reminder': { customerName: 'Ananya Sharma', bookingNumber: 'BK-2026-000142', returnDate: addDays(today, 1), items: rented(-2, 1), lateFee },
    'overdue-notice': { customerName: 'Ananya Sharma', bookingNumber: 'BK-2026-000142', returnDate: addDays(today, -2), daysLate: 2, items: rented(-5, -2), lateFeeSoFar: lateFee.type === 'per_day_flat' ? lateFee.value * Math.max(0, 2 - lateFee.graceDays) : 0, lateFee },
    'thank-you': { customerName: 'Ananya Sharma', reference: 'BK-2026-000142', kind: 'rental', reviewUrl: reviewUrl || undefined },
    invoice: { customerName: 'Ananya Sharma', documentTitle: 'Rental invoice', number: 'BK-2026-000142', issuedAt: at(0), total: 5_250_000, paid: 2_000_000, balanceDue: 3_250_000, depositHeld: 0, url: `${origin}/api/documents/sample-document-link`, linkExpiresAt: at(7) },
    'booking-cancellation': { customerName: 'Ananya Sharma', bookingNumber: 'BK-2026-000142', items, refunds: [{ label: 'Advance refunded', amount: 2_000_000, method: 'UPI' }] },
    'staff-invite': { name: 'Priya Desai', invitedBy: 'Meera Krishnan', role: 'staff', url: `${origin}/accept-invite/sample-invite-token`, expiresAt: at(3) },
    'password-reset': { name: 'Priya Desai', url: `${origin}/reset-password/sample-reset-token`, expiresAt: new Date(Date.parse(at(0)) + 30 * 60_000).toISOString() },
    'password-changed': { name: 'Priya Desai', changedAt: at(0), how: 'reset', loginUrl: `${origin}/login` },
    'access-request': { adminName: 'Meera Krishnan', name: 'Kavya Reddy', email: 'kavya@example.com', message: 'I start on the counter on Monday. Meera asked me to request an account.', requestedAt: at(0), inviteUrl: `${origin}/admin/staff?invite=1&name=Kavya%20Reddy&email=kavya%40example.com` },
    'new-sign-in': { name: 'Priya Desai', signedInAt: at(0), device: 'Chrome on Windows', securityUrl: `${origin}/account/security` },
  };
}
