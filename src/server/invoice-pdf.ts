import 'server-only';
import { join } from 'node:path';
import { formatDayLabel, formatInstant, type IsoDay } from '@/lib/day';
import { c as colour } from '@/lib/email/theme';
import type { InvoiceLine, InvoiceModel } from '@/lib/invoice';
import { bookingPositionRows, depositRows, documentTitle, PAYMENT_KIND_LABEL, paymentLabel, STATUS_WORDS, totalRows, type DocRow } from '@/lib/invoice-text';
import { formatMoney } from '@/lib/money';
import type { BookingDTO, PaymentDTO, ReceiptDTO } from '@/services/types';
import type { StoredSettings } from './settings';

/*
 * Server PDFs (D-239, D-334): the same documents the browser prints (src/components/print), drawn
 * with react-pdf's layout engine and pdfkit. The tree is built as plain react-pdf nodes, not React
 * elements: route handlers run on React's server build, which react-pdf's reconciler can't use, and
 * nothing here needs a component model. Wording comes from src/lib/invoice-text.ts, so the PDF and
 * the printed page say the same thing. Geist (OFL, src/server/fonts) covers ₹ and typographic marks.
 */

export type PdfFormat = 'a4' | 'thermal';

/** Page widths in points: A4, and an 80 mm roll whose length follows the content. */
const A4 = { width: 595.28, height: 841.89 };
const ROLL_WIDTH = 226.77;
const FONT = 'Geist';
const FONT_FILE = join(process.cwd(), 'src', 'server', 'fonts', 'Geist-Regular.ttf');

type Style = Record<string, string | number | Record<string, boolean>>;
type PdfNode = { type: string; box: object; style: Style; props: Record<string, unknown>; children: PdfNode[] } | { type: 'TEXT_INSTANCE'; value: string };

const node = (type: string, style: Style, children: (PdfNode | null | false | undefined)[], props: Record<string, unknown> = {}): PdfNode => ({
  type,
  box: {},
  style,
  props,
  children: children.filter((x): x is PdfNode => Boolean(x)),
});
const view = (style: Style, ...children: (PdfNode | null | false | undefined)[]) => node('VIEW', style, children);
const text = (value: string, style: Style = {}) => node('TEXT', style, [{ type: 'TEXT_INSTANCE', value }]);

/* ---------- formatting ---------- */

function formatters(s: StoredSettings) {
  const money = (minor: number) => formatMoney(minor, { currency: s.currency, minorDigits: s.currencyMinorDigits, locale: s.locale });
  const day = (d: IsoDay, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) => formatDayLabel(d, opts, s.locale);
  const at = (iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) => formatInstant(iso, opts, s.locale, s.timezone);
  return { money, day, at };
}
type Fmt = ReturnType<typeof formatters>;

/* ---------- building blocks ---------- */

interface Sizes {
  base: number;
  small: number;
  title: number;
  store: number;
  gap: number;
  thermal: boolean;
}

const SIZES: Record<PdfFormat, Sizes> = {
  a4: { base: 9.5, small: 8, title: 11, store: 18, gap: 14, thermal: false },
  thermal: { base: 8, small: 7, title: 9, store: 12, gap: 8, thermal: true },
};

const muted = { color: colour.textSecondary };
const rule = { borderBottomWidth: 0.75, borderBottomColor: colour.border, borderBottomStyle: 'solid' };
const label = (value: string, z: Sizes) => text(value.toUpperCase(), { fontSize: z.small, color: colour.textSecondary, letterSpacing: 0.6, marginBottom: 3 });

function rows(list: DocRow[], z: Sizes, width?: number) {
  return view(
    { width: width ?? '100%', ...(width ? { marginLeft: 'auto' } : {}) },
    ...list.map(([l, v, em]) =>
      view(
        {
          flexDirection: 'row',
          justifyContent: 'space-between',
          paddingVertical: 1.5,
          ...(em === 'grand' ? { borderTopWidth: 1, borderTopColor: colour.ink, borderTopStyle: 'solid', marginTop: 3, paddingTop: 4 } : {}),
        },
        text(l, { fontSize: em === 'grand' ? z.title : z.base, ...(em ? {} : muted), flexShrink: 1, paddingRight: 6 }),
        text(v, { fontSize: em === 'grand' ? z.title : z.base, textAlign: 'right' })
      )
    )
  );
}

function storeHeader(s: StoredSettings, z: Sizes, right: PdfNode[]) {
  const store = [
    text(s.storeName, { fontSize: z.store, lineHeight: 1.2, marginBottom: 4 }),
    s.address ? text(s.address, { fontSize: z.small, ...muted }) : null,
    s.phone || s.email ? text([s.phone, s.email].filter(Boolean).join(' · '), { fontSize: z.small, ...muted }) : null,
    s.taxId ? text(`Tax ID ${s.taxId}`, { fontSize: z.small, ...muted }) : null,
  ];
  if (z.thermal) return view({ ...rule, paddingBottom: z.gap / 2, marginBottom: z.gap / 2 }, ...store, view({ marginTop: 4 }, ...right));
  return view({ flexDirection: 'row', justifyContent: 'space-between', ...rule, paddingBottom: z.gap, marginBottom: z.gap }, view({ maxWidth: 300 }, ...store), view({ alignItems: 'flex-end' }, ...right));
}

function banner(value: string, z: Sizes) {
  return view({ borderWidth: 1, borderColor: colour.ink, borderStyle: 'solid', padding: 5, marginBottom: z.gap }, text(value, { fontSize: z.base }));
}

function prose(title: string, body: string | undefined, z: Sizes) {
  if (!body?.trim()) return null;
  return view({ marginTop: z.gap / 2 }, label(title, z), text(body.trim(), { fontSize: z.small, ...muted, lineHeight: 1.35 }));
}

function page(format: PdfFormat, children: PdfNode[]) {
  const z = SIZES[format];
  // No ligatures: "fi"/"fl" glyphs lose their text in copy-paste and screen readers ("outfit" read back as "outft").
  return node('PAGE', { fontFamily: FONT, fontSize: z.base, color: colour.text, padding: z.thermal ? 10 : 40, fontFeatureSettings: { liga: false, clig: false } }, children, { size: format === 'a4' ? A4 : { width: ROLL_WIDTH } });
}

/* ---------- invoice, booking slip ---------- */

const rate = (l: InvoiceLine, money: Fmt['money']) => (l.kind === 'sale' ? money(l.unitPrice) : `${money(l.unitPrice)} ${l.priceUnit === 'per_day' ? '/ day' : '/ rental'}`);

function rentalDates(l: InvoiceLine, day: Fmt['day']) {
  if (!l.startDate || !l.endDate) return '';
  const short = { day: 'numeric', month: 'short' } as const;
  return `${day(l.startDate, l.startDate.slice(0, 4) === l.endDate.slice(0, 4) ? short : undefined)} – ${day(l.endDate)}`;
}

function lineDetail(l: InvoiceLine, f: Fmt) {
  if (l.kind === 'sale') return 'Sale · yours to keep';
  const days = l.rentalDays !== undefined ? ` · ${l.rentalDays} ${l.rentalDays === 1 ? 'day' : 'days'}` : '';
  return `Rental · ${rentalDates(l, f.day)}${days}${l.returned ? ' · returned' : ''}`;
}

function itemTable(m: InvoiceModel, f: Fmt, z: Sizes) {
  const showDeposit = !z.thermal && m.lines.some((l) => l.deposit > 0);
  const head = (t: string, width: number | string, right = false) => text(t, { width, fontSize: z.small, ...muted, ...(right ? { textAlign: 'right' } : {}) });
  const cell = (t: string, width: number | string, right = false, style: Style = {}) => text(t, { width, ...(right ? { textAlign: 'right' } : {}), ...style });
  const W = z.thermal ? { qty: 18, rate: 0, amount: 62, deposit: 0 } : { qty: 28, rate: 112, amount: 78, deposit: showDeposit ? 72 : 0 };
  const items = m.lines.map((l) =>
    view(
      { flexDirection: 'row', ...rule, paddingVertical: 4 },
      view({ flexGrow: 1, flexShrink: 1, paddingRight: 6 }, text(l.name), text(lineDetail(l, f), { fontSize: z.small, ...muted })),
      cell(String(l.qty), W.qty, true),
      W.rate ? cell(rate(l, f.money), W.rate, true) : null,
      cell(f.money(l.gross), W.amount, true),
      W.deposit ? cell(l.deposit > 0 ? f.money(l.deposit) : '—', W.deposit, true) : null
    )
  );
  const fees = m.fees.map((fee) =>
    view(
      { flexDirection: 'row', ...rule, paddingVertical: 4 },
      view(
        { flexGrow: 1, flexShrink: 1, paddingRight: 6 },
        text(fee.label),
        text([`Fee`, fee.lineName, fee.kind === 'extension_fee' && fee.day ? `new return ${f.day(fee.day)}` : fee.day ? f.day(fee.day) : '', fee.lateDays ? `${fee.lateDays} ${fee.lateDays === 1 ? 'day' : 'days'} late` : ''].filter(Boolean).join(' · '), { fontSize: z.small, ...muted })
      ),
      cell('1', W.qty, true),
      W.rate ? cell(f.money(fee.amount), W.rate, true) : null,
      cell(f.money(fee.amount), W.amount, true),
      W.deposit ? cell('—', W.deposit, true) : null
    )
  );
  return view(
    { marginBottom: z.gap },
    view({ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colour.ink, borderBottomStyle: 'solid', paddingBottom: 3 }, view({ flexGrow: 1 }, head('Item', '100%')), head('Qty', W.qty, true), W.rate ? head('Rate', W.rate, true) : null, head('Amount', W.amount, true), W.deposit ? head('Deposit', W.deposit, true) : null),
    ...items,
    ...fees
  );
}

function paymentList(payments: PaymentDTO[], f: Fmt, z: Sizes) {
  if (!payments.length) return null;
  return view(
    { marginTop: z.gap },
    label(z.thermal ? 'Payments' : 'Payments received and refunds', z),
    ...payments.map((p) =>
      view(
        { flexDirection: 'row', justifyContent: 'space-between', ...rule, paddingVertical: 3 },
        view(
          { flexShrink: 1, paddingRight: 6 },
          text(paymentLabel(p)),
          text([f.at(p.at), p.method, p.receiptNumber].filter(Boolean).join(' · '), { fontSize: z.small, ...muted })
        ),
        text(`${p.direction === 'out' ? '−' : ''}${f.money(p.amount)}`, { textAlign: 'right' })
      )
    )
  );
}

function invoiceDoc(m: InvoiceModel, s: StoredSettings, format: PdfFormat): PdfNode {
  const z = SIZES[format];
  const f = formatters(s);
  const title = documentTitle(m);
  const rentals = m.lines.some((l) => l.kind === 'rental');
  const deposit = depositRows(m, f.money);
  const totals = rows(totalRows(m, s, f.money), z, z.thermal ? undefined : 230);
  const body: (PdfNode | null)[] = [
    storeHeader(s, z, [
      text(title.toUpperCase(), { fontSize: z.small, ...muted, letterSpacing: 0.6 }),
      text(m.number, { fontSize: z.title }),
      text(`${f.at(m.issuedAt, { day: 'numeric', month: 'short', year: 'numeric' })} · ${STATUS_WORDS[m.status] ?? m.status}`, { fontSize: z.small, ...muted }),
    ]),
  ];
  if (m.closed) body.push(banner(`${m.kind === 'sale' ? 'This invoice is void.' : 'This booking was cancelled.'} Nothing further is due.`, z));
  if (m.isSlip) body.push(banner('Not a bill. A receipt is given each time a payment is made.', z));
  body.push(
    view(
      { flexDirection: z.thermal ? 'column' : 'row', marginBottom: z.gap },
      view(
        { flexGrow: 1 },
        label('Billed to', z),
        m.customer ? text(m.customer.name) : text('Walk-in customer'),
        // Masked on purpose (B4): the document never carries the full number or address.
        m.customer?.phone ? text(m.customer.phone, { fontSize: z.small, ...muted }) : null,
        m.customer?.email ? text(m.customer.email, { fontSize: z.small, ...muted }) : null
      ),
      m.servedBy ? view({ flexGrow: 1, ...(z.thermal ? { marginTop: 4 } : {}) }, label('Served by', z), text(m.servedBy)) : null
    ),
    itemTable(m, f, z)
  );
  if (z.thermal) body.push(totals, deposit.length ? view({ marginTop: z.gap }, label('Security deposit (refundable)', z), rows(deposit, z)) : null);
  else
    body.push(
      view(
        { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
        view({ width: 230 }, deposit.length ? view({ borderWidth: 0.75, borderColor: colour.border, borderStyle: 'solid', padding: 8 }, label('Security deposit', z), text('Refundable. Kept apart from the bill and not included in the total.', { fontSize: z.small, ...muted, marginBottom: 4 }), rows(deposit, z)) : null),
        totals
      )
    );
  body.push(
    paymentList(m.payments, f, z),
    rentals ? prose(`Rental agreement · terms version ${s.terms.version}`, s.terms.text, z) : null,
    prose('Refund policy', s.terms.refundPolicy, z),
    text(`Thank you for choosing ${s.storeName}. Keep this ${m.kind === 'sale' ? 'invoice' : m.isSlip ? 'slip' : 'invoice'} for returns and refunds.`, { fontSize: z.small, ...muted, marginTop: z.gap, textAlign: 'center' })
  );
  return node('DOCUMENT', {}, [page(format, body.filter((x): x is PdfNode => x !== null))], { title: `${title} ${m.number}`, author: s.storeName, creator: s.storeName, producer: s.storeName, language: 'en' });
}

/* ---------- rental receipt (D-192) ---------- */

function receiptDoc(b: BookingDTO, r: ReceiptDTO, s: StoredSettings, format: PdfFormat): PdfNode {
  const z = SIZES[format];
  const f = formatters(s);
  const body: PdfNode[] = [
    storeHeader(s, z, [text('RENTAL RECEIPT', { fontSize: z.small, ...muted, letterSpacing: 0.6 }), text(r.number, { fontSize: z.title }), text(f.at(r.at), { fontSize: z.small, ...muted }), text(`Booking ${b.bookingNumber}`, { fontSize: z.small, ...muted })]),
    view({ marginBottom: z.gap }, label('Billed to', z), text(b.customer.name), b.customer.phone ? text(b.customer.phone, { fontSize: z.small, ...muted }) : null),
    view(
      { marginBottom: z.gap },
      ...b.lines.map((l) =>
        view(
          { flexDirection: 'row', justifyContent: 'space-between', ...rule, paddingVertical: 3 },
          view({ flexShrink: 1, paddingRight: 6 }, text(l.qty > 1 ? `${l.qty} × ${l.name}` : l.name), text(`Pickup ${f.day(l.startDate, { day: 'numeric', month: 'short' })} · return ${f.day(l.endDate)}`, { fontSize: z.small, ...muted })),
          text(f.money(l.lineTotal), { textAlign: 'right' })
        )
      )
    ),
    label('Received on this receipt', z),
    rows(
      [...r.payments.map((p): DocRow => [`${PAYMENT_KIND_LABEL[p.kind]}${p.kind === 'deposit' ? ' (refundable)' : ''} · ${p.method}`, f.money(p.amount)]), ['Received', f.money(r.total), 'grand']],
      z
    ),
    view({ marginTop: z.gap }, label('The booking today', z), rows(bookingPositionRows(b, s, f.money).map(([l, v, strong]): DocRow => [l, v, strong ? 'strong' : undefined]), z)),
    text(`Received by ${r.takenBy.name}. Rental terms version ${s.terms.version} accepted at booking.`, { fontSize: z.small, ...muted, marginTop: z.gap }),
  ];
  const policy = prose('Refund policy', s.terms.refundPolicy, z);
  if (policy) body.push(policy);
  return node('DOCUMENT', {}, [page(format, body)], { title: `Rental receipt ${r.number}`, author: s.storeName, creator: s.storeName, producer: s.storeName, language: 'en' });
}

/* ---------- rendering ---------- */

type Engine = {
  layout: (doc: unknown, fonts: unknown) => Promise<unknown>;
  render: (ctx: unknown, layout: unknown) => NodeJS.ReadableStream;
  fonts: unknown;
  PDFDocument: new (opts: Record<string, unknown>) => unknown;
};
let engine: Promise<Engine> | null = null;

/** Loaded on first use: a PDF is rare next to every other request this instance serves. */
function loadEngine(): Promise<Engine> {
  engine ??= Promise.all([import('@react-pdf/layout'), import('@react-pdf/render'), import('@react-pdf/font'), import('pdfkit')]).then(([layout, render, font, pdfkit]) => {
    const fonts = new font.default();
    fonts.register({ family: FONT, src: FONT_FILE });
    // No hyphenation: names and document numbers must never break mid-word.
    fonts.registerHyphenationCallback((word: string) => [word]);
    return { layout: layout.default as Engine['layout'], render: render.default as unknown as Engine['render'], fonts, PDFDocument: pdfkit.default as unknown as Engine['PDFDocument'] };
  });
  engine.catch(() => (engine = null));
  return engine;
}

async function toBuffer(doc: PdfNode): Promise<Buffer> {
  const e = await loadEngine();
  const props = (doc as { props: Record<string, string> }).props;
  const ctx = new e.PDFDocument({ compress: true, autoFirstPage: false, displayTitle: true, lang: 'en', info: { Title: props.title, Author: props.author, Creator: props.creator, Producer: props.producer, CreationDate: new Date() } });
  const stream = e.render(ctx, await e.layout(doc, e.fonts));
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    stream.on('data', (c: Buffer) => chunks.push(Buffer.from(c)));
    stream.on('end', () => resolve());
    stream.on('error', reject);
  });
  return Buffer.concat(chunks);
}

export const renderInvoicePdf = (m: InvoiceModel, s: StoredSettings, format: PdfFormat) => toBuffer(invoiceDoc(m, s, format));
export const renderReceiptPdf = (b: BookingDTO, r: ReceiptDTO, s: StoredSettings, format: PdfFormat) => toBuffer(receiptDoc(b, r, s, format));
