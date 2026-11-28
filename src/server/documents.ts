import 'server-only';
import { randomBytes } from 'node:crypto';
import { rentalInvoice, saleInvoice } from '@/lib/invoice';
import { documentTitle } from '@/lib/invoice-text';
import type { BookingDetailResponse, OrderDTO, ReceiptDTO } from '@/services/types';
import { bookingDetail, orderDto, orderPayments } from './booking-views';
import { blindIndex, blindIndexes, safeEqual } from './crypto';
import { failures } from './errors';
import { renderInvoicePdf, renderReceiptPdf, type PdfFormat } from './invoice-pdf';
import { getStoreSettings, type StoredSettings } from './settings';
import { objectStore } from './storage';

/*
 * The customer's paper as a PDF (D-334, D-335): which document an order means, rendered on the
 * server, kept in the PRIVATE bucket, and handed out only as short-lived links.
 *   sale order               → sale invoice (TBV-…)
 *   rental order + receipt   → that rental receipt (RCP-…)
 *   rental order + 'invoice' → the booking's rental invoice (BK-…), every payment so far
 *   rental order, nothing    → the booking slip (GET …/invoice prints the invoice instead)
 * The number is the order's own (issued once at checkout from its counter), so regenerating a
 * PDF never issues or changes a number. Contact details on the paper are masked (B4).
 */

/** A signed GET of a stored PDF: long enough to open, too short to pass around (D-334). */
export const DOCUMENT_URL_TTL_SEC = 5 * 60;
/** An emailed link opens the PDF for this long (D-335); each open mints a fresh 5-minute URL. */
export const DOCUMENT_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Where emailed copies live (`documents/sent/<orderId>-<random>.pdf`). */
export const SENT_PREFIX = 'documents/sent/';

/** The order a stored document belongs to, from its key. */
export const orderIdOfKey = (key: string) => (key.startsWith(SENT_PREFIX) ? key.slice(SENT_PREFIX.length).split('-')[0] : key.split('/')[1]) ?? '';

export type DocumentKind = 'sale_invoice' | 'rental_invoice' | 'booking_slip' | 'receipt';

export interface DocumentRequest {
  format: PdfFormat;
  bookingId?: string;
  receiptId?: string;
  /** 'invoice' = the full rental invoice; 'default' = what an email sends without one (receipt or slip). */
  document: 'invoice' | 'default';
}

export interface ResolvedDocument {
  kind: DocumentKind;
  title: string;
  number: string;
  filename: string;
  order: OrderDTO;
  bookingId?: string;
  /** For the email body. */
  summary: { issuedAt: string; total: number; paid: number; balanceDue: number; depositHeld: number; customerName: string };
  render: (settings: StoredSettings) => Promise<Buffer>;
}

const safeName = (number: string) => number.replace(/[^A-Za-z0-9-]/g, '');

/** What `orderId` + the request mean; NOT_FOUND for a booking or receipt that isn't this order's. */
export async function resolveDocument(orderId: string, req: DocumentRequest): Promise<ResolvedDocument> {
  const order = await orderDto(orderId);
  const customerName = order.customer?.name ?? 'Customer';
  if (order.kind === 'sale') {
    const payments = await orderPayments(orderId);
    const model = saleInvoice(order, payments);
    return {
      kind: 'sale_invoice',
      title: documentTitle(model),
      number: model.number,
      filename: `${safeName(model.number)}.pdf`,
      order,
      summary: { issuedAt: model.issuedAt, total: model.totals.charges, paid: model.totals.paid, balanceDue: model.totals.balanceDue, depositHeld: 0, customerName },
      render: (s) => renderInvoicePdf(model, s, req.format),
    };
  }

  const bookingId = req.bookingId ?? order.bookingIds[0];
  if (!bookingId || !order.bookingIds.includes(bookingId)) throw failures.notFound('That booking');
  const detail: BookingDetailResponse = await bookingDetail(bookingId);
  const b = detail.booking;

  if (req.receiptId) {
    const receipt: ReceiptDTO | undefined = detail.receipts.find((r) => r.id === req.receiptId);
    if (!receipt) throw failures.notFound('That receipt');
    return {
      kind: 'receipt',
      title: 'Rental receipt',
      number: receipt.number,
      filename: `${safeName(receipt.number)}.pdf`,
      order,
      bookingId,
      summary: { issuedAt: receipt.at, total: b.rentalTotal + b.extensionFees + b.lateFees + b.damageCharges, paid: b.paid, balanceDue: b.balanceDue, depositHeld: b.depositHeld, customerName: b.customer.name },
      render: (s) => renderReceiptPdf(b, receipt, s, req.format),
    };
  }

  // The email default is the slip (D-192); the invoice route and `document: 'invoice'` print every payment.
  const model = req.document === 'invoice' ? rentalInvoice(b, detail.payments, detail.returns, order) : rentalInvoice(b, [], [], order);
  const kind: DocumentKind = model.isSlip ? 'booking_slip' : 'rental_invoice';
  return {
    kind,
    title: documentTitle(model),
    number: model.number,
    filename: `${safeName(model.number)}${kind === 'booking_slip' ? '-slip' : ''}.pdf`,
    order,
    bookingId,
    summary: { issuedAt: model.issuedAt, total: model.totals.charges, paid: model.totals.paid, balanceDue: model.totals.balanceDue, depositHeld: model.totals.depositHeld, customerName: b.customer.name },
    render: (s) => renderInvoicePdf(model, s, req.format),
  };
}

/**
 * Renders the document and stores it in the private bucket. The download key is stable per
 * document and format (a regeneration overwrites it with the current state); an emailed copy gets
 * its own key, so the link shows exactly what was sent.
 */
export async function storeDocument(doc: ResolvedDocument, req: DocumentRequest, opts: { emailed?: boolean } = {}): Promise<{ key: string; bytes: number }> {
  const settings = await getStoreSettings({ fresh: true });
  const pdf = await doc.render(settings);
  const part = (req.receiptId ?? doc.bookingId ?? doc.order.id).toLowerCase();
  // Emailed copies share one prefix so the daily cron can sweep them after the link expires (8 days, D-378).
  const key = opts.emailed
    ? `${SENT_PREFIX}${doc.order.id}-${randomBytes(12).toString('hex')}.pdf`
    : `documents/${doc.order.id}/${doc.kind.replace('_', '-')}-${part}-${req.format}.pdf`;
  const store = await objectStore();
  await store.put('private', key, pdf, 'application/pdf');
  return { key, bytes: pdf.length };
}

export async function signedDocumentUrl(key: string, filename: string): Promise<{ url: string; expiresAt: string }> {
  const store = await objectStore();
  return { url: await store.presignGet(key, DOCUMENT_URL_TTL_SEC, { filename }), expiresAt: new Date(Date.now() + DOCUMENT_URL_TTL_SEC * 1000).toISOString() };
}

/* ---------- emailed links (D-335) ---------- */

/*
 * `<payload>.<mac>`: payload = base64url JSON { k: storage key, f: filename, e: expiry ms }, mac =
 * HMAC (an HKDF subkey of DATA_ENCRYPTION_KEY) over it. Only keys under documents/ are ever signed,
 * and opening a link only ever presigns that one private object, so a forged or altered link can
 * reach nothing else. Opening it again later mints a new 5-minute URL until `e`.
 */
const LINK_CONTEXT = 'document-link/v1';
const toMac = (hex: string) => Buffer.from(hex, 'hex').toString('base64url');
const mac = (payload: string) => toMac(blindIndex(payload, LINK_CONTEXT));
/** During a key rotation a link signed with the previous key still opens until it expires (key-rotation.md §2). */
const validMac = (payload: string, sig: string) => blindIndexes(payload, LINK_CONTEXT).some((hex) => safeEqual(sig, toMac(hex)));

export function documentLinkToken(key: string, filename: string, now = Date.now()): { token: string; expiresAt: string } {
  const e = now + DOCUMENT_LINK_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ k: key, f: filename, e })).toString('base64url');
  return { token: `${payload}.${mac(payload)}`, expiresAt: new Date(e).toISOString() };
}

/** The stored key and filename behind a link, or null when it is forged, altered or expired. */
export function openDocumentLink(token: string, now = Date.now()): { key: string; filename: string } | null {
  const [payload, sig, extra] = token.split('.');
  if (!payload || !sig || extra !== undefined || !validMac(payload, sig)) return null;
  try {
    const { k, f, e } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { k?: unknown; f?: unknown; e?: unknown };
    if (typeof k !== 'string' || !k.startsWith('documents/') || typeof f !== 'string' || typeof e !== 'number' || now > e) return null;
    return { key: k, filename: f };
  } catch {
    return null;
  }
}
