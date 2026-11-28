'use client';

import type { ReactNode } from 'react';
import { formatDayLabel, formatInstant, type IsoDay } from '@/lib/day';
import { rentalInvoice, saleInvoice } from '@/lib/invoice';
import { bookingPositionRows, PAYMENT_KIND_LABEL } from '@/lib/invoice-text';
import { formatMoney } from '@/lib/money';
import type { BookingDTO, OrderDTO, PaymentDTO, PosSettings, ReceiptDTO } from '@/services';
import { InvoiceDocument, type DocFormat } from './Invoice';

/*
 * The customer's paper (D-191, D-192, D-199).
 *   SaleInvoice    a sale order: TBV-…, paid in full (the invoice template, Invoice.tsx)
 *   RentalReceipt  one payment event on a booking: RCP-…, with the booking's position
 *   BookingSlip    a booking with nothing paid yet: BK-…, not a bill (the invoice template)
 * The full rental invoice with every payment is the preview page /admin/bookings/[id]/invoice.
 */

function useFormat(settings: PosSettings) {
  const money = (minor: number) => formatMoney(minor, { currency: settings.currency, minorDigits: settings.currencyMinorDigits, locale: settings.locale });
  const day = (d: IsoDay, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) => formatDayLabel(d, opts, settings.locale);
  const at = (iso: string) => formatInstant(iso, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }, settings.locale, settings.timezone);
  return { money, day, at };
}

function Header({ settings, kind, number, at, extra }: { settings: PosSettings; kind: string; number: string; at: string; extra?: ReactNode }) {
  return (
    <header className="flex justify-between gap-4 border-b border-line pb-3">
      <div>
        <p className="font-display text-2xl font-medium">{settings.storeName}</p>
        <p className="max-w-xs text-xs text-fg-secondary">{settings.address}</p>
        <p className="text-xs text-fg-secondary">
          {settings.phone} · {settings.email}
        </p>
        {settings.taxId && <p className="text-xs text-fg-secondary">Tax ID {settings.taxId}</p>}
      </div>
      <div className="text-right">
        <p className="text-xs font-semibold uppercase tracking-wide text-fg-secondary">{kind}</p>
        <p className="font-semibold tabular">{number}</p>
        <p className="text-xs text-fg-secondary tabular">{at}</p>
        {extra}
      </div>
    </header>
  );
}

function Customer({ c }: { c?: { name: string; phone?: string } }) {
  if (!c) return null;
  return (
    <p>
      <span className="text-fg-secondary">Billed to </span>
      <span className="font-medium">{c.name}</span>
      {c.phone ? ` · ${c.phone}` : ''}
    </p>
  );
}

function Totals({ rows }: { rows: [label: string, value: string, strong?: boolean][] }) {
  return (
    <dl className="ml-auto flex w-full max-w-72 flex-col gap-0.5 tabular">
      {rows.map(([label, value, strong]) => (
        <div key={label} className={strong ? 'flex justify-between font-semibold' : 'flex justify-between text-fg-secondary'}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const RefundPolicy = ({ text }: { text?: string }) =>
  text?.trim() ? (
    <section className="flex flex-col gap-1 border-t border-line pt-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-secondary">Refund policy</h3>
      <p className="whitespace-pre-line text-xs text-fg-secondary">{text}</p>
    </section>
  ) : null;

function RentalLines({ booking: b, settings }: { booking: BookingDTO; settings: PosSettings }) {
  const { money, day } = useFormat(settings);
  return (
    <table className="w-full text-left tabular">
      <thead className="border-b border-line text-xs text-fg-secondary">
        <tr>
          <th className="py-1 font-medium">Item</th>
          <th className="py-1 text-right font-medium">Qty</th>
          <th className="py-1 text-right font-medium">Rent</th>
        </tr>
      </thead>
      <tbody>
        {b.lines.map((l, i) => (
          <tr key={i} className="border-b border-line">
            <td className="py-1.5">
              {l.name}
              <span className="block text-xs text-fg-secondary">
                Pickup {day(l.startDate, { day: 'numeric', month: 'short' })} · return {day(l.endDate)}
              </span>
            </td>
            <td className="py-1.5 text-right">{l.qty}</td>
            <td className="py-1.5 text-right">{money(l.lineTotal)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A sale order's invoice: the items, paid in full. */
export function SaleInvoice({ settings, order, payments, format }: { settings: PosSettings; order: OrderDTO; payments: PaymentDTO[]; format?: DocFormat }) {
  return <InvoiceDocument model={saleInvoice(order, payments)} settings={settings} format={format} />;
}

/** One rental payment event (D-192): what was paid this time, then where the booking stands. */
export function RentalReceipt({ settings, booking: b, receipt: r, format = 'a4' }: { settings: PosSettings; booking: BookingDTO; receipt: ReceiptDTO; format?: DocFormat }) {
  const { money, at } = useFormat(settings);
  return (
    <article className={format === 'thermal' ? 'doc doc-thermal gap-3 text-xs' : 'doc doc-a4 text-sm'} aria-label={`Rental receipt ${r.number}`}>
      <Header settings={settings} kind="Rental receipt" number={r.number} at={at(r.at)} extra={<p className="text-xs text-fg-secondary tabular">Booking {b.bookingNumber}</p>} />
      <Customer c={b.customer} />
      <RentalLines booking={b} settings={settings} />
      <section className="flex flex-col gap-1">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-secondary">Received on this receipt</h3>
        <ul className="flex flex-col gap-0.5 tabular">
          {r.payments.map((p) => (
            <li key={p.id} className="flex justify-between gap-3">
              <span>
                {PAYMENT_KIND_LABEL[p.kind]}
                {p.kind === 'deposit' && ' (refundable)'} · {p.method}
              </span>
              <span>{money(p.amount)}</span>
            </li>
          ))}
          <li className="flex justify-between gap-3 border-t border-line pt-1 font-semibold">
            <span>Received</span>
            <span>{money(r.total)}</span>
          </li>
        </ul>
      </section>
      <section className="flex flex-col gap-1">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-secondary">The booking today</h3>
        <Totals rows={bookingPositionRows(b, settings, money)} />
      </section>
      <p className="text-xs text-fg-secondary">
        Received by {r.takenBy.name}. Rental terms version {settings.terms.version} accepted at booking.
      </p>
      <RefundPolicy text={settings.terms.refundPolicy} />
    </article>
  );
}

/** A booking with nothing paid yet: the customer's reference, not a bill (D-192). */
export function BookingSlip({ settings, booking, format }: { settings: PosSettings; booking: BookingDTO; format?: DocFormat }) {
  return <InvoiceDocument model={rentalInvoice(booking, [], [])} settings={settings} format={format} />;
}
