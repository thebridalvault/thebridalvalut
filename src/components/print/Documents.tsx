'use client';

import type { ReactNode } from 'react';
import { PAYMENT_KIND_LABEL } from '@/components/admin/DetailParts';
import { balanceDueWhen } from '@/lib/booking-constants';
import { formatDayLabel, formatInstant, type IsoDay } from '@/lib/day';
import { formatMoney } from '@/lib/money';
import type { BookingDTO, OrderDTO, PaymentDTO, PosSettings, ReceiptDTO } from '@/services';

/*
 * The customer's paper (D-191, D-192). Placeholders for the Phase 9 template (D-24: jsPDF,
 * OQ-31: A4); they print from the browser until then and already carry what the template needs.
 *   SaleInvoice    a sale order: TBV-…, paid in full
 *   RentalReceipt  one payment event on a booking: RCP-…, with the booking's position
 *   BookingSlip    a booking with nothing paid yet: BK-…, not a bill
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
    <dl className="ml-auto flex w-72 flex-col gap-0.5 tabular">
      {rows.map(([label, value, strong]) => (
        <div key={label} className={strong ? 'flex justify-between font-semibold' : 'flex justify-between text-fg-secondary'}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const Footnote = () => <p className="border-t border-dashed border-line pt-2 text-center text-xs text-fg-subtle">Template placeholder · final layout and PDF in Phase 9</p>;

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

/** Where the booking stands: everything charged, paid, still due, and the deposit. */
function bookingRows(b: BookingDTO, settings: PosSettings, money: (n: number) => string): [string, string, boolean?][] {
  const charges = b.rentalTotal + b.extensionFees + b.lateFees + b.damageCharges;
  return [
    ['Rent', money(b.rentalTotal)],
    ...(b.extensionFees > 0 ? [['Extension fees', money(b.extensionFees)] as [string, string]] : []),
    ...(b.lateFees > 0 ? [['Late fees', money(b.lateFees)] as [string, string]] : []),
    ...(b.damageCharges > 0 ? [['Damage charges', money(b.damageCharges)] as [string, string]] : []),
    ...(charges !== b.rentalTotal ? [['Total charges', money(charges), true] as [string, string, boolean]] : []),
    ['Paid to date', money(b.paid)],
    [b.balanceDue > 0 && b.status === 'reserved' ? `Balance due ${balanceDueWhen(settings.rental.requireFullPaymentAtPickup)}` : 'Balance due', money(b.balanceDue), true],
    ...(b.depositDue > 0 ? [[b.depositHeld > 0 ? 'Security deposit held (refundable)' : 'Security deposit due at pickup', money(b.depositHeld > 0 ? b.depositHeld : b.depositDue)] as [string, string]] : []),
  ];
}

/** A sale order's invoice: the items, paid in full. */
export function SaleInvoice({ settings, order: o, payments }: { settings: PosSettings; order: OrderDTO; payments: PaymentDTO[] }) {
  const { money, at } = useFormat(settings);
  return (
    <article className="flex flex-col gap-4 bg-surface p-6 text-sm text-fg">
      <Header settings={settings} kind="Sale invoice" number={o.number} at={at(o.createdAt)} />
      <Customer c={o.customer} />
      <table className="w-full text-left tabular">
        <thead className="border-b border-line text-xs text-fg-secondary">
          <tr>
            <th className="py-1 font-medium">Item</th>
            <th className="py-1 text-right font-medium">Qty</th>
            <th className="py-1 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {o.saleLines.map((l, i) => (
            <tr key={i} className="border-b border-line">
              <td className="py-1.5">{l.name}</td>
              <td className="py-1.5 text-right">{l.qty}</td>
              <td className="py-1.5 text-right">{money(l.unitPrice * l.qty)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Totals
        rows={[
          ['Subtotal', money(o.totals.subtotal)],
          ...(o.totals.discount > 0 ? [['Discount', `−${money(o.totals.discount)}`] as [string, string]] : []),
          ...(o.totals.tax > 0 ? [[settings.tax.mode === 'inclusive' ? 'Tax included' : 'Tax', money(o.totals.tax)] as [string, string]] : []),
          ['Total', money(o.totals.total), true],
          ['Paid', money(o.paid), true],
        ]}
      />
      {payments.length > 0 && <p className="text-xs text-fg-secondary">Paid in full by {[...new Set(payments.map((p) => p.method))].join(', ')}.</p>}
      <Footnote />
    </article>
  );
}

/** One rental payment event (D-192): what was paid this time, then where the booking stands. */
export function RentalReceipt({ settings, booking: b, receipt: r }: { settings: PosSettings; booking: BookingDTO; receipt: ReceiptDTO }) {
  const { money, at } = useFormat(settings);
  return (
    <article className="flex flex-col gap-4 bg-surface p-6 text-sm text-fg">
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
        <Totals rows={bookingRows(b, settings, money)} />
      </section>
      <p className="text-xs text-fg-secondary">
        Received by {r.takenBy.name}. Rental terms version {settings.terms.version} accepted at booking.
      </p>
      <Footnote />
    </article>
  );
}

/** A booking with nothing paid yet: the customer's reference, not a bill (D-192). */
export function BookingSlip({ settings, booking: b }: { settings: PosSettings; booking: BookingDTO }) {
  const { money, at } = useFormat(settings);
  return (
    <article className="flex flex-col gap-4 bg-surface p-6 text-sm text-fg">
      <Header settings={settings} kind="Booking slip · not a bill" number={b.bookingNumber} at={at(b.createdAt)} />
      <Customer c={b.customer} />
      <RentalLines booking={b} settings={settings} />
      <Totals rows={bookingRows(b, settings, money)} />
      <p className="text-xs text-fg-secondary">
        A receipt is given each time a payment is made. Rental terms version {settings.terms.version} accepted at booking.
      </p>
      <Footnote />
    </article>
  );
}
