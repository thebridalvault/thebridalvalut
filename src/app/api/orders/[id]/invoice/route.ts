import { z } from 'zod';
import { apiRoute } from '@/server/api-route';
import { resolveDocument, signedDocumentUrl, storeDocument } from '@/server/documents';
import { ObjectId } from '@/validators/common';
import { invoiceQuerySchema } from '@/validators/email';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * GET /api/orders/[id]/invoice?format=a4|thermal[&bookingId][&receiptId] (AD-11i, B7; D-334):
 * renders the PDF on the server, stores it in the private bucket and answers with a 5-minute
 * signed link: a 303 redirect to it (the screen opens this URL in a new tab), or JSON
 * { url, expiresAt, number, filename } when the caller asks for application/json. A sale prints
 * its invoice, a rental the booking's full invoice, `receiptId` that receipt. Regenerating
 * reuses the order's number (issued once at checkout) and overwrites the stored copy.
 */
export const GET = apiRoute(
  { permission: 'orders:invoice_pdf', auth: 'session', params: z.object({ id: ObjectId }), query: invoiceQuerySchema, rateLimit: { key: 'user', limit: 60, windowSec: 3600 } },
  async ({ params, query, req }) => {
    const request = { format: query.format, bookingId: query.bookingId, receiptId: query.receiptId, document: 'invoice' as const };
    const doc = await resolveDocument(params.id, request);
    const { key } = await storeDocument(doc, request);
    const link = await signedDocumentUrl(key, doc.filename);
    if (req.headers.get('accept')?.includes('application/json')) return { ...link, number: doc.number, filename: doc.filename };
    return new Response(null, { status: 303, headers: { location: link.url, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  }
);
