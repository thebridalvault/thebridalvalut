import type { ReactNode } from 'react';
import { formatDayLabel, formatInstant, type IsoDay } from '@/lib/day';
import type { InvoiceLine, InvoiceModel } from '@/lib/invoice';
import { depositRows, documentTitle, paymentLabel, STATUS_WORDS, totalRows, type DocRow } from '@/lib/invoice-text';
import { formatMoney } from '@/lib/money';
import type { PaymentDTO, PosSettings } from '@/services/types';

/*
 * The invoice template (Phase 9, D-199), A4 and 80 mm thermal. Print-ready HTML and CSS
 * (src/styles/documents.css): sizes in mm and pt, @page from the page that prints it, no
 * script needed to lay out, so Puppeteer can render the same markup to PDF later
 * (`page.pdf({ preferCSSPageSize: true, printBackground: true })` after `[data-print-ready]`).
 * Everything arrives as props: the model from src/lib/invoice.ts, wording from settings.
 * Sale and rental lines are labelled in words, never by colour alone.
 */

export type DocFormat = 'a4' | 'thermal';

function formatters(settings: PosSettings) {
  const money = (minor: number) => formatMoney(minor, { currency: settings.currency, minorDigits: settings.currencyMinorDigits, locale: settings.locale });
  const day = (d: IsoDay, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) => formatDayLabel(d, opts, settings.locale);
  const at = (iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) => formatInstant(iso, opts, settings.locale, settings.timezone);
  return { money, day, at };
}
type Fmt = ReturnType<typeof formatters>;

export { documentTitle };

function rate(l: InvoiceLine, money: Fmt['money']) {
  if (l.kind === 'sale') return money(l.unitPrice);
  return `${money(l.unitPrice)} ${l.priceUnit === 'per_day' ? '/ day' : '/ rental'}`;
}

function rentalDates(l: InvoiceLine, day: Fmt['day']) {
  if (!l.startDate || !l.endDate) return null;
  const short = { day: 'numeric', month: 'short' } as const;
  return `${day(l.startDate, l.startDate.slice(0, 4) === l.endDate.slice(0, 4) ? short : undefined)} – ${day(l.endDate)}`;
}

function Rows({ rows, className }: { rows: DocRow[]; className?: string }) {
  return (
    <dl className={className}>
      {rows.map(([label, value, em], i) => (
        <div key={`${label}-${i}`} className={em ? `doc-row doc-row-${em}` : 'doc-row'}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Text({ title, text, className }: { title: string; text?: string; className?: string }) {
  if (!text?.trim()) return null;
  return (
    <section className={`doc-keep ${className ?? ''}`}>
      <h2 className="doc-label">{title}</h2>
      <p className="doc-prose">{text}</p>
    </section>
  );
}

interface DocProps {
  model: InvoiceModel;
  settings: PosSettings;
  /** Printed beside the title, e.g. "Customer copy". */
  copyLabel?: string;
}

/** The customer's paper for one order or booking, on A4 or an 80 mm roll. */
export function InvoiceDocument({ format = 'a4', ...props }: DocProps & { format?: DocFormat }) {
  return format === 'thermal' ? <Thermal {...props} /> : <A4 {...props} />;
}

function A4({ model: m, settings: s, copyLabel }: DocProps) {
  const f = formatters(s);
  const title = documentTitle(m);
  const rentals = m.lines.some((l) => l.kind === 'rental');
  const showDeposit = m.lines.some((l) => l.deposit > 0);
  const deposit = depositRows(m, f.money);
  return (
    <article className="doc doc-a4" aria-label={`${title} ${m.number}`}>
      <header className="doc-head">
        <div>
          <p className="doc-store">{s.storeName}</p>
          <p className="doc-muted doc-pre">{s.address}</p>
          <p className="doc-muted">
            {s.phone} · {s.email}
          </p>
          {s.taxId && <p className="doc-muted">Tax ID {s.taxId}</p>}
        </div>
        <div className="doc-head-meta">
          <p className="doc-title">{title}</p>
          <p className="doc-number">{m.number}</p>
          <Rows
            className="doc-meta"
            rows={[
              ['Date', f.at(m.issuedAt, { day: 'numeric', month: 'short', year: 'numeric' })],
              ['Status', STATUS_WORDS[m.status] ?? m.status],
              ...(copyLabel ? [['Copy', copyLabel] as [string, string]] : []),
            ]}
          />
        </div>
      </header>

      {m.closed && <p className="doc-banner">{m.kind === 'sale' ? 'This invoice is void.' : 'This booking was cancelled.'} Nothing further is due.</p>}
      {m.isSlip && <p className="doc-banner">Not a bill. A receipt is given each time a payment is made.</p>}

      <section className="doc-parties">
        <div>
          <h2 className="doc-label">Billed to</h2>
          {m.customer ? (
            <>
              <p className="doc-strong">{m.customer.name}</p>
              {m.customer.phone && <p>{m.customer.phone}</p>}
              {m.customer.email && <p>{m.customer.email}</p>}
            </>
          ) : (
            <p>Walk-in customer</p>
          )}
        </div>
        {m.servedBy && (
          <div>
            <h2 className="doc-label">Served by</h2>
            <p>{m.servedBy}</p>
          </div>
        )}
      </section>

      <table className="doc-table">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Type</th>
            {rentals && <th scope="col">Rental dates</th>}
            <th scope="col" className="doc-num">Qty</th>
            <th scope="col" className="doc-num">Rate</th>
            <th scope="col" className="doc-num">Amount</th>
            {showDeposit && <th scope="col" className="doc-num">Deposit</th>}
          </tr>
        </thead>
        <tbody>
          {m.lines.map((l, i) => (
            <tr key={i}>
              <td>
                <span className="doc-strong">{l.name}</span>
              </td>
              <td>
                <span className="doc-tag">{l.kind === 'sale' ? 'Sale' : 'Rental'}</span>
              </td>
              {rentals && (
                <td>
                  {l.kind === 'rental' ? (
                    <>
                      {rentalDates(l, f.day)}
                      {l.rentalDays !== undefined && (
                        <span className="doc-sub">
                          {l.rentalDays} {l.rentalDays === 1 ? 'day' : 'days'}
                          {l.returned ? ' · returned' : ''}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="doc-muted">Yours to keep</span>
                  )}
                </td>
              )}
              <td className="doc-num">{l.qty}</td>
              <td className="doc-num">{rate(l, f.money)}</td>
              <td className="doc-num">{f.money(l.gross)}</td>
              {showDeposit && <td className="doc-num">{l.deposit > 0 ? f.money(l.deposit) : '—'}</td>}
            </tr>
          ))}
          {m.fees.map((fee, i) => (
            <tr key={`fee-${i}`}>
              <td>
                <span className="doc-strong">{fee.label}</span>
                {fee.lineName && <span className="doc-sub">{fee.lineName}</span>}
              </td>
              <td>
                <span className="doc-tag">Fee</span>
              </td>
              {rentals && (
                <td>
                  {fee.kind === 'extension_fee' && fee.day ? `New return ${f.day(fee.day)}` : fee.day ? f.day(fee.day) : ''}
                  {fee.lateDays ? <span className="doc-sub">{fee.lateDays} {fee.lateDays === 1 ? 'day' : 'days'} late</span> : null}
                </td>
              )}
              <td className="doc-num">1</td>
              <td className="doc-num">{f.money(fee.amount)}</td>
              <td className="doc-num">{f.money(fee.amount)}</td>
              {showDeposit && <td className="doc-num">—</td>}
            </tr>
          ))}
        </tbody>
      </table>

      <section className="doc-sums">
        <div className="doc-sums-side">
          {deposit.length > 0 && (
            <div className="doc-box doc-keep">
              <h2 className="doc-label">Security deposit</h2>
              <p className="doc-muted">Refundable. Kept apart from the bill and not included in the total.</p>
              <Rows rows={deposit} />
            </div>
          )}
        </div>
        <Rows className="doc-totals doc-keep" rows={totalRows(m, s, f.money)} />
      </section>

      <Payments payments={m.payments} f={f} />

      <div className="doc-fine">
        {rentals && <Text title={`Rental agreement · terms version ${s.terms.version}`} text={s.terms.text} />}
        <Text title="Refund policy" text={s.terms.refundPolicy} />
      </div>

      <Signatures model={m} settings={s} />

      <footer className="doc-foot">
        Thank you for choosing {s.storeName}. Keep this {m.kind === 'sale' ? 'invoice' : m.isSlip ? 'slip' : 'invoice'} for returns and refunds.
      </footer>
    </article>
  );
}

function Payments({ payments, f, compact }: { payments: PaymentDTO[]; f: Fmt; compact?: boolean }) {
  if (!payments.length) return null;
  if (compact) {
    return (
      <section className="doc-keep">
        <h2 className="doc-label">Payments</h2>
        {payments.map((p) => (
          <div key={p.id} className="doc-line">
            <div className="doc-row">
              <span>{paymentLabel(p)}</span>
              <span>{`${p.direction === 'out' ? '−' : ''}${f.money(p.amount)}`}</span>
            </div>
            <p className="doc-sub">
              {f.at(p.at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · {p.method}
              {p.receiptNumber ? ` · ${p.receiptNumber}` : ''}
            </p>
          </div>
        ))}
      </section>
    );
  }
  return (
    <section className="doc-keep">
      <h2 className="doc-label">Payments received and refunds</h2>
      <table className="doc-table doc-table-compact">
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">For</th>
            <th scope="col">Method</th>
            <th scope="col">Receipt</th>
            <th scope="col" className="doc-num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {payments.map((p) => (
            <tr key={p.id}>
              <td>{f.at(p.at)}</td>
              <td>{paymentLabel(p)}</td>
              <td>{p.method}</td>
              <td>{p.receiptNumber ?? '—'}</td>
              <td className="doc-num">{`${p.direction === 'out' ? '−' : ''}${f.money(p.amount)}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Signatures({ model: m, settings: s }: { model: InvoiceModel; settings: PosSettings }) {
  return (
    <section className="doc-signatures doc-keep">
      {m.kind === 'rental' && <p className="doc-muted doc-wide">I have read and accept the rental agreement above and received the items listed in good condition.</p>}
      <Signature label="Customer signature" name={m.customer?.name} />
      <Signature label={`For ${s.storeName}`} name={m.servedBy} />
    </section>
  );
}

const Signature = ({ label, name }: { label: string; name?: ReactNode }) => (
  <div className="doc-sign">
    <div className="doc-sign-line" aria-hidden="true" />
    <p className="doc-row">
      <span className="doc-label">{label}</span>
      <span className="doc-muted">Date</span>
    </p>
    {name && <p>{name}</p>}
  </div>
);

/** 80 mm roll: one column, the same content, smaller type, items stacked. */
function Thermal({ model: m, settings: s, copyLabel }: DocProps) {
  const f = formatters(s);
  const title = documentTitle(m);
  const deposit = depositRows(m, f.money);
  return (
    <article className="doc doc-thermal" aria-label={`${title} ${m.number}`}>
      <header className="doc-center">
        <p className="doc-store">{s.storeName}</p>
        <p className="doc-pre">{s.address}</p>
        <p>{s.phone}</p>
        {s.taxId && <p>Tax ID {s.taxId}</p>}
      </header>
      <hr className="doc-rule" />
      <div className="doc-center">
        <p className="doc-title">{title}</p>
        <p className="doc-number">{m.number}</p>
        <p>{f.at(m.issuedAt)}</p>
        <p>
          {STATUS_WORDS[m.status] ?? m.status}
          {copyLabel ? ` · ${copyLabel}` : ''}
        </p>
      </div>
      {m.closed && <p className="doc-banner">{m.kind === 'sale' ? 'Void.' : 'Cancelled.'} Nothing further is due.</p>}
      {m.isSlip && <p className="doc-banner">Not a bill. A receipt is given with each payment.</p>}
      <hr className="doc-rule" />
      <p>
        <span className="doc-label">Customer </span>
        {m.customer ? `${m.customer.name}${m.customer.phone ? ` · ${m.customer.phone}` : ''}` : 'Walk-in customer'}
      </p>
      {m.servedBy && (
        <p>
          <span className="doc-label">Served by </span>
          {m.servedBy}
        </p>
      )}
      <hr className="doc-rule" />
      {m.lines.map((l, i) => (
        <div key={i} className="doc-line">
          <p>
            <span className="doc-tag">{l.kind === 'sale' ? 'Sale' : 'Rental'}</span> <span className="doc-strong">{l.name}</span>
          </p>
          {l.kind === 'rental' && (
            <p className="doc-sub">
              {rentalDates(l, f.day)}
              {l.rentalDays !== undefined ? ` · ${l.rentalDays} ${l.rentalDays === 1 ? 'day' : 'days'}` : ''}
            </p>
          )}
          <div className="doc-row">
            <span>
              {l.qty} × {rate(l, f.money)}
            </span>
            <span>{f.money(l.gross)}</span>
          </div>
          {l.deposit > 0 && (
            <div className="doc-row doc-muted">
              <span>Deposit (refundable)</span>
              <span>{f.money(l.deposit)}</span>
            </div>
          )}
        </div>
      ))}
      {m.fees.map((fee, i) => (
        <div key={`fee-${i}`} className="doc-line">
          <div className="doc-row">
            <span>
              <span className="doc-tag">Fee</span> {fee.label}
              {fee.lateDays ? `, ${fee.lateDays} ${fee.lateDays === 1 ? 'day' : 'days'}` : ''}
            </span>
            <span>{f.money(fee.amount)}</span>
          </div>
          {fee.lineName && <p className="doc-sub">{fee.lineName}</p>}
        </div>
      ))}
      <hr className="doc-rule" />
      <Rows className="doc-totals" rows={totalRows(m, s, f.money)} />
      {deposit.length > 0 && (
        <>
          <hr className="doc-rule" />
          <h2 className="doc-label">Security deposit · not in the total</h2>
          <Rows rows={deposit} />
        </>
      )}
      {m.payments.length > 0 && <hr className="doc-rule" />}
      <Payments payments={m.payments} f={f} compact />
      <hr className="doc-rule" />
      {m.lines.some((l) => l.kind === 'rental') && <Text title={`Rental terms · version ${s.terms.version}`} text={s.terms.text} />}
      <Text title="Refund policy" text={s.terms.refundPolicy} />
      <div className="doc-sign">
        <div className="doc-sign-line" aria-hidden="true" />
        <p className="doc-label">Customer signature</p>
      </div>
      <p className="doc-center doc-foot">Thank you · {s.storeName}</p>
    </article>
  );
}
