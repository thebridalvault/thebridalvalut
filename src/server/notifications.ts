import 'server-only';
import type { Types } from 'mongoose';
import { computeBookingTotals } from '@/lib/billing';
import { balanceDueWhen } from '@/lib/booking-constants';
import { PAYMENT_KIND_LABEL } from '@/lib/invoice-text';
import type { EmailTemplateKey } from '@/lib/email-templates';
import { sampleEmailData } from '@/lib/email/samples';
import type { EmailData, EmailItem } from '@/lib/email/templates';
import { describeDevice } from '@/lib/user-agent';
import { Customer } from '@/models/Customer';
import { Order } from '@/models/Order';
import { User } from '@/models/User';
import type { BookingDTO } from '@/services/types';
import type { AuditEntry } from './audit';
import { bookingDetail } from './booking-views';
import { pepperHash } from './crypto';
import { storeToday } from './product-availability';
import { openField } from './customer-pii';
import { DOCUMENT_LINK_TTL_MS, documentLinkToken, resolveDocument, storeDocument, type DocumentRequest } from './documents';
import { afterResponse, sendEmail, sendTemplate, type SendOutcome } from './email';
import { env } from './env';
import { ApiFailure } from './errors';
import { getStoreSettings } from './settings';

/*
 * Emails to customers and staff (D-200). Customer messages now go on WhatsApp (docs/whatsapp); the
 * customer emails here are the fallback Settings › WhatsApp can turn on (off by default), sent once
 * per WhatsApp message (`fallback:<notificationId>`), plus a document staff email by hand while the
 * fallback is on. Staff emails (new-device alert, test sends) are unchanged. Customer addresses are
 * decrypted here and nowhere else, used for the send and dropped: they never reach a log, an audit
 * row or a response (the response says only "queued").
 */

type Audit = (entry: AuditEntry, opts?: { critical?: boolean }) => Promise<void>;

/** The customer's name and email on file; none for an erased or merged record. */
async function customerAddress(customerId: Types.ObjectId | string | undefined): Promise<{ name: string; email?: string } | null> {
  if (!customerId) return null;
  const c = await Customer.findById(customerId, { name: 1, emailEnc: 1, anonymisedAt: 1, mergedInto: 1 }).lean<{ _id: Types.ObjectId; name: string; emailEnc?: string; anonymisedAt?: Date; mergedInto?: unknown }>();
  if (!c || c.anonymisedAt || c.mergedInto) return null;
  return { name: c.name, email: openField(String(c._id), 'email', c.emailEnc) };
}

const items = (b: BookingDTO): EmailItem[] => b.lines.map((l) => ({ name: l.name, qty: l.qty, mode: 'rent', startDate: l.startDate, endDate: l.endDate }));

/** The app origin for links in emails (APP_URL; required in production). */
const origin = (fallback?: string) => env().APP_URL ?? fallback ?? 'http://localhost:3000';

/** What a fallback email came to: sent, already sent, failed, or no address on file. */
export type FallbackOutcome = SendOutcome | 'no_address';

/* ---------- booking confirmation ---------- */

export async function sendBookingConfirmation(bookingId: string, dedupeKey = `booking-confirmation:${bookingId}`): Promise<FallbackOutcome> {
  const { booking: b } = await bookingDetail(bookingId);
  const to = await customerAddress(b.customer.id);
  if (!to?.email) return 'no_address';
  const [settings, order] = await Promise.all([getStoreSettings(), Order.findById(b.orderId, { termsVersion: 1 }).lean<{ termsVersion?: number }>()]);
  return sendEmail(
    'booking-confirmation',
    to.email,
    {
      customerName: to.name,
      bookingNumber: b.bookingNumber,
      items: items(b),
      rentTotal: b.rentalTotal,
      paid: b.paid,
      balanceDue: b.balanceDue,
      balanceWhen: balanceDueWhen(settings.rental.requireFullPaymentAtPickup),
      depositDue: b.depositDue,
      depositPaid: b.depositHeld,
      termsVersion: order?.termsVersion ?? settings.terms.version,
    },
    settings,
    { bookingId, orderId: b.orderId, dedupeKey }
  );
}

/* ---------- cancellation ---------- */

export async function sendCancellationEmail(bookingId: string, dedupeKey = `booking-cancellation:${bookingId}`): Promise<FallbackOutcome> {
  const { booking: b, payments } = await bookingDetail(bookingId);
  if (b.status !== 'cancelled') return 'failed';
  const to = await customerAddress(b.customer.id);
  if (!to?.email) return 'no_address';
  const settings = await getStoreSettings();
  // The refunds posted with the cancellation: money out in the same transaction, just before it.
  const since = b.cancellation ? Date.parse(b.cancellation.at) - 10_000 : Infinity;
  const refunds = payments
    .filter((p) => p.direction === 'out' && Date.parse(p.at) >= since)
    .map((p) => ({ label: PAYMENT_KIND_LABEL[p.kind], amount: p.amount, method: p.method }));
  return sendEmail('booking-cancellation', to.email, { customerName: to.name, bookingNumber: b.bookingNumber, items: items(b), refunds }, settings, {
    bookingId,
    orderId: b.orderId,
    dedupeKey,
  });
}

/* ---------- reminders (fallback for the WhatsApp reminders) ---------- */

export async function sendReminderEmail(kind: 'pickup-reminder' | 'return-reminder' | 'overdue-notice', bookingId: string, dedupeKey: string, now = new Date()): Promise<FallbackOutcome> {
  const detail = await bookingDetail(bookingId);
  const b = detail.booking;
  const to = await customerAddress(b.customer.id);
  if (!to?.email) return 'no_address';
  const settings = await getStoreSettings();
  const t = computeBookingTotals({ booking: b, payments: detail.payments, returns: detail.returns, settings, asOf: now });
  const meta = { bookingId, orderId: b.orderId, dedupeKey };
  const rule = settings.rental.lateFee;
  if (kind === 'pickup-reminder') {
    const pickupDate = b.lines.reduce((m, l) => (l.startDate < m ? l.startDate : m), b.lines[0]!.startDate);
    return sendEmail(kind, to.email, { customerName: to.name, bookingNumber: b.bookingNumber, pickupDate, items: items(b), balanceDue: t.balanceDue, balanceWhen: balanceDueWhen(settings.rental.requireFullPaymentAtPickup), depositDue: Math.max(0, t.depositDue - t.invoice.depositTaken) }, settings, meta);
  }
  if (!t.dueDate) return 'failed';
  if (kind === 'return-reminder') return sendEmail(kind, to.email, { customerName: to.name, bookingNumber: b.bookingNumber, returnDate: t.dueDate, items: items(b), lateFee: rule }, settings, meta);
  return sendEmail(kind, to.email, { customerName: to.name, bookingNumber: b.bookingNumber, returnDate: t.dueDate, daysLate: t.lateDays, items: items(b), lateFeeSoFar: t.lateFeesAccrued, lateFee: rule }, settings, meta);
}

/* ---------- a document as a link (fallback for bills, receipts and the final bill) ---------- */

export async function emailDocumentFallback(orderId: string, req: DocumentRequest, dedupeKey: string): Promise<FallbackOutcome> {
  const doc = await resolveDocument(orderId, req);
  const customer = await customerAddress(doc.order.customer?.id);
  if (!customer?.email) return 'no_address';
  const { key } = await storeDocument(doc, req, { emailed: true });
  const link = documentLinkToken(key, doc.filename);
  const settings = await getStoreSettings();
  return sendEmail(
    'invoice',
    customer.email,
    { customerName: customer.name, documentTitle: doc.title, number: doc.number, issuedAt: doc.summary.issuedAt, total: doc.summary.total, paid: doc.summary.paid, balanceDue: doc.summary.balanceDue, depositHeld: doc.summary.depositHeld, url: `${origin()}/api/documents/${link.token}`, linkExpiresAt: link.expiresAt },
    settings,
    { orderId, bookingId: doc.bookingId, dedupeKey }
  );
}

/* ---------- POST /api/orders/[id]/email ---------- */

/**
 * Renders the document, stores a copy for this email in the private bucket and sends a link to it
 * (D-335): the PDF itself is never attached, so a forwarded or leaked email holds no file, and the
 * link stops working after 7 days. `to` defaults to the customer's address on file.
 */
export async function emailOrderDocument(
  orderId: string,
  input: { to?: string; receiptId?: string; document?: 'invoice' },
  ctx: { audit: Audit; req: Request }
): Promise<{ queued: true; to: string }> {
  const req: DocumentRequest = { format: 'a4', receiptId: input.receiptId, document: input.document ?? 'default' };
  const doc = await resolveDocument(orderId, req);
  // Customer emails are the WhatsApp fallback now (docs/whatsapp): a manual one only while it is on.
  if (!(await getStoreSettings()).whatsapp.emailFallback) {
    throw new ApiFailure('INVALID_TRANSITION', 'Customer emails are off: bills go on WhatsApp. Turn on the email fallback in Settings › WhatsApp to email one.', { from: 'whatsapp', action: 'email' });
  }
  const customer = await customerAddress(doc.order.customer?.id);
  const to = input.to ?? customer?.email;
  if (!to) {
    const message = 'This customer has no email on file. Enter an address to send it to.';
    throw new ApiFailure('VALIDATION_FAILED', message, { issues: [{ code: 'custom', path: ['to'], message }] });
  }
  const { key } = await storeDocument(doc, req, { emailed: true });
  const link = documentLinkToken(key, doc.filename);
  const settings = await getStoreSettings();
  const url = `${origin(new URL(ctx.req.url).origin)}/api/documents/${link.token}`;
  const sent = await sendTemplate(
    'invoice',
    to,
    { customerName: customer?.name ?? doc.summary.customerName, documentTitle: doc.title, number: doc.number, issuedAt: doc.summary.issuedAt, total: doc.summary.total, paid: doc.summary.paid, balanceDue: doc.summary.balanceDue, depositHeld: doc.summary.depositHeld, url, linkExpiresAt: link.expiresAt },
    settings,
    { orderId, bookingId: doc.bookingId }
  );
  // Audited without the address: only whether it was the customer's own and a keyed hash (D-241).
  await ctx.audit(
    { action: 'order.email', entity: 'order', entityId: orderId, outcome: sent ? 'success' : 'failure', meta: { document: doc.kind, number: doc.number, toCustomer: !input.to || input.to === customer?.email, toHash: pepperHash(to.toLowerCase()), linkDays: DOCUMENT_LINK_TTL_MS / 86_400_000 } },
    { critical: true }
  );
  if (!sent) throw new ApiFailure('SERVICE_UNAVAILABLE', 'The email couldn’t be sent just now. Try again in a minute, or print it instead.', { retryAfterSec: 60 });
  return { queued: true, to };
}

/* ---------- new-device sign-in (D-340) ---------- */

/** Remembered browser + system pairs per account. */
export const KNOWN_DEVICES_MAX = 10;

/**
 * After a successful sign-in: remembers this browser and system (a keyed hash of "Chrome on
 * Windows", never the raw user agent) and emails the person when the account has signed in before
 * but never from this one. The first sign-in of an account sends nothing.
 */
export async function noteSignInDevice(userId: string, userAgent: string | undefined, req?: { origin?: string }): Promise<void> {
  const device = describeDevice(userAgent);
  const key = pepperHash(`device:${device}`);
  const now = new Date();
  const before = await User.findOneAndUpdate(
    { _id: userId },
    [
      {
        $set: {
          knownDevices: {
            $slice: [{ $concatArrays: [{ $filter: { input: { $ifNull: ['$knownDevices', []] }, cond: { $ne: ['$$this.key', key] } } }, [{ key, lastSeenAt: now }]] }, -KNOWN_DEVICES_MAX],
          },
        },
      },
    ],
    { projection: { name: 1, email: 1, knownDevices: 1 }, updatePipeline: true }
  ).lean<{ name: string; email: string; knownDevices?: { key: string }[] }>();
  if (!before) return;
  const known = before.knownDevices ?? [];
  if (known.length === 0 || known.some((d) => d.key === key)) return;
  const settings = await getStoreSettings();
  await afterResponse(() => sendTemplate('new-sign-in', before.email, { name: before.name, signedInAt: now.toISOString(), device, securityUrl: `${origin(req?.origin)}/account/security` }, settings, { userId }));
}

/* ---------- POST /api/emails/test (AD-13) ---------- */

/** The template with sample data and the store's own settings, "[Test]" in the subject (D-200). */
export async function sendTestEmail(template: EmailTemplateKey, to: string, ctx: { audit: Audit; req: Request }): Promise<{ queued: true; to: string }> {
  const [settings, today] = await Promise.all([getStoreSettings(), storeToday()]);
  const samples = sampleEmailData(today, { lateFee: settings.rental.lateFee, origin: origin(new URL(ctx.req.url).origin) });
  const sent = await sendTemplate(template, to, samples[template] as EmailData[typeof template], settings, { test: true });
  await ctx.audit({ action: 'email.test', entity: 'email_template', entityId: template, outcome: sent ? 'success' : 'failure', meta: { toHash: pepperHash(to) } });
  if (!sent) throw new ApiFailure('SERVICE_UNAVAILABLE', 'The test email couldn’t be sent. Check the email settings, then try again.', { retryAfterSec: 60 });
  return { queued: true, to };
}
