import { z } from 'zod';
import { isEmailTemplateKey, type EmailTemplateKey } from '@/lib/email-templates';
import { ObjectId } from './common';

/* Emails and printed documents (api-contract §3 B7). */

const address = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter an email like name@example.com.'));

/** POST /api/emails/test (AD-13): a template with sample data, to any address (Admin, 10 an hour). */
export const emailTestSchema = z.object({
  template: z.string().refine(isEmailTemplateKey, 'Unknown email template.').transform((v) => v as EmailTemplateKey),
  to: address,
});

/**
 * POST /api/orders/[id]/email: `to` defaults to the customer's address on file. A sale sends its
 * invoice; a rental sends receipt `receiptId`, its invoice with `document: 'invoice'`, else the
 * booking slip (D-192). The email carries a link to the PDF, never the file (D-335).
 */
export const orderEmailSchema = z.object({
  to: address.optional(),
  receiptId: ObjectId.optional(),
  document: z.literal('invoice').optional(),
});

/** GET /api/orders/[id]/invoice */
export const invoiceQuerySchema = z.object({
  format: z.enum(['a4', 'thermal']).default('a4'),
  bookingId: ObjectId.optional(),
  receiptId: ObjectId.optional(),
});

export type EmailTestInput = z.input<typeof emailTestSchema>;
export type OrderEmailInput = z.input<typeof orderEmailSchema>;
export type InvoiceQuery = z.output<typeof invoiceQuerySchema>;
