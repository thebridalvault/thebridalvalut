'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { CalendarClock, Mail, Printer, ScanBarcode, ShoppingBag } from 'lucide-react';
import { BookingSlip, RentalReceipt, SaleInvoice } from '@/components/print/Documents';
import { printDocument } from '@/components/print/print';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { balanceDueWhen } from '@/lib/booking-constants';
import { diffDays } from '@/lib/day';
import { ease } from '@/lib/motion';
import { api, errorMessage, isApiError, type BookingDetailResponse, type OrderDTO, type PaymentDTO } from '@/services';
import { usePosCart, usePosScanner } from '@/stores/usePosCart';
import { usePos } from './PosContext';
import { SCAN_GAP_MS, SCAN_MIN_LENGTH } from './ScanField';

type OrderData = { order: OrderDTO; payments: PaymentDTO[] };
type Email = { orderId: string; receiptId?: string; title: string; address?: string };

/**
 * After checkout (P-04 on the register): one card per bill (D-191). A sale invoice, and for a
 * rental the booking with its receipt, or a booking slip when nothing was paid (D-192). Each
 * prints and emails on its own. A scan here starts the next sale with that item (D-137).
 */
export function Confirmation({ orderIds }: { orderIds: string[] }) {
  const { settings } = usePos();
  const dismiss = usePosCart((s) => s.dismissCompleted);
  const queue = usePosScanner((s) => s.queue);
  const first = useQuery(`pos:order:${orderIds[0]}`, () => api.orders.get(orderIds[0]!));
  const second = useQuery(orderIds[1] ? `pos:order:${orderIds[1]}` : null, () => api.orders.get(orderIds[1]!));
  const orders = [first.data, second.data].filter((d): d is NonNullable<typeof d> => Boolean(d));
  const saleData = orders.find((d) => d.order.kind === 'sale');
  const rentalOrder = orders.find((d) => d.order.kind === 'rental')?.order;
  const bookingId = rentalOrder?.bookingIds[0];
  const booking = useQuery(bookingId ? `pos:booking:${bookingId}` : null, () => api.bookings.get(bookingId!));
  const [email, setEmail] = useState<Email | null>(null);
  const [preview, setPreview] = useState<'sale' | 'rental' | null>(null);
  const newSale = useRef<HTMLButtonElement>(null);
  const loaded = orders.length === orderIds.length;

  // Scanner burst + Enter anywhere on this screen: queue the code and go back to the register.
  useEffect(() => {
    let chars = '';
    let last = 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const now = performance.now();
      if (e.key === 'Enter') {
        if (chars.length >= SCAN_MIN_LENGTH && now - last <= SCAN_GAP_MS * 3) {
          e.preventDefault();
          e.stopPropagation();
          queue(chars);
          dismiss();
        }
        chars = '';
        return;
      }
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      chars = now - last > SCAN_GAP_MS ? e.key : chars + e.key;
      last = now;
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [queue, dismiss]);

  useEffect(() => {
    if (loaded) newSale.current?.focus();
  }, [loaded]);

  const failed = first.error ?? second.error;
  if (failed && !loaded) {
    return (
      <EmptyState
        tone="error"
        size="comfortable"
        title="The order was saved, but it didn’t load here"
        description={`${errorMessage(failed)} Find it under Bookings or in search, or start the next sale.`}
        action={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => (first.error ? first.reload() : second.reload())}>Try again</Button>
            <Button variant="dark" onClick={dismiss}>New sale</Button>
          </div>
        }
      />
    );
  }

  if (!loaded) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4" aria-busy="true" aria-label="Loading the order">
        <Skeleton className="h-24" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  const b = booking.data;
  const receipt = b?.receipts.at(-1);
  const customer = (saleData?.order ?? rentalOrder)?.customer;
  const shown = preview ?? (saleData ? 'sale' : 'rental');
  const saleDoc = saleData && <SaleInvoice settings={settings} order={saleData.order} payments={saleData.payments} />;
  const rentalDoc = b && (receipt ? <RentalReceipt settings={settings} booking={b.booking} receipt={receipt} /> : <BookingSlip settings={settings} booking={b.booking} />);
  const title = saleData && rentalOrder ? 'Sale complete, booking confirmed' : saleData ? 'Sale complete' : 'Booking confirmed';

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <section aria-labelledby="done-heading" className="flex flex-col gap-5">
        <div className="flex items-center gap-4">
          <span className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-success-subtle text-success" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="size-8" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
              <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35, ease: ease.out }} />
            </svg>
          </span>
          <div>
            <h2 id="done-heading" className="font-display text-3xl font-medium text-fg">
              {title}
            </h2>
            {customer && <p className="text-lg text-fg-secondary">{customer.name}</p>}
          </div>
        </div>

        {saleData && (
          <SaleCard
            data={saleData}
            onPrint={() => printDocument(saleDoc)}
            onEmail={() => setEmail({ orderId: saleData.order.id, title: `Email sale invoice ${saleData.order.number}`, address: saleData.order.customer?.email })}
          />
        )}
        {rentalOrder && (
          <RentalCard
            number={rentalOrder.number}
            data={b}
            loading={!b && !booking.error}
            onPrint={() => rentalDoc && printDocument(rentalDoc)}
            onEmail={() => setEmail({ orderId: rentalOrder.id, receiptId: receipt?.id, title: receipt ? `Email receipt ${receipt.number}` : `Email booking slip ${rentalOrder.number}`, address: rentalOrder.customer?.email })}
          />
        )}

        <div className="flex flex-wrap gap-3">
          <Button ref={newSale} variant="dark" size="lg" leftIcon={<ShoppingBag className="size-5" />} onClick={dismiss}>
            New sale
          </Button>
        </div>
        <p className="flex items-center gap-2 text-sm text-fg-secondary">
          <ScanBarcode className="size-4" aria-hidden="true" /> Scan the next item to start a new sale straight away.
        </p>
      </section>

      <section aria-labelledby="receipt-heading" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 id="receipt-heading" className="text-sm font-medium text-fg-secondary">
            Preview
          </h2>
          {saleData && rentalOrder && (
            <SegmentedControl
              label="Document to preview"
              value={shown}
              onValueChange={setPreview}
              options={[
                { value: 'sale', label: 'Sale invoice' },
                { value: 'rental', label: !b ? 'Rental' : receipt ? 'Rental receipt' : 'Booking slip' },
              ]}
            />
          )}
        </div>
        <div className="max-h-[70vh] overflow-y-auto rounded-lg border border-line bg-surface shadow-sm">{shown === 'sale' ? saleDoc : (rentalDoc ?? <Skeleton className="m-6 h-64" />)}</div>
      </section>

      {email && <EmailModal email={email} onClose={() => setEmail(null)} />}
    </div>
  );
}

function SaleCard({ data: { order: o, payments }, onPrint, onEmail }: { data: OrderData; onPrint: () => void; onEmail: () => void }) {
  const { money } = usePos();
  return (
    <article aria-labelledby="sale-card" className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="sale-card" className="flex items-center gap-2 text-base font-semibold text-fg">
          <ShoppingBag className="size-4" aria-hidden="true" /> Sale invoice <span className="tabular">{o.number}</span>
        </h3>
        <span className="text-sm text-fg-secondary">Paid in full</span>
      </header>
      <ul className="flex flex-col gap-1 text-sm">
        {o.saleLines.map((l, i) => (
          <li key={i} className="flex justify-between gap-3 tabular">
            <span>
              {l.qty} × {l.name}
            </span>
            <span>{money(l.unitPrice * l.qty - l.discount)}</span>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 border-t border-line pt-3 text-sm tabular">
        <Fact label="Total" value={money(o.totals.total)} strong />
        <Fact label={`Paid by ${[...new Set(payments.map((p) => p.method))].join(', ')}`} value={money(o.paid)} />
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" leftIcon={<Printer className="size-4" />} onClick={onPrint}>
          Print invoice
        </Button>
        <Button variant="outline" leftIcon={<Mail className="size-4" />} onClick={onEmail}>
          Email invoice
        </Button>
      </div>
    </article>
  );
}

function RentalCard({ number, data, loading, onPrint, onEmail }: { number: string; data?: BookingDetailResponse; loading: boolean; onPrint: () => void; onEmail: () => void }) {
  const { money, day, settings } = usePos();
  const b = data?.booking;
  const receipt = data?.receipts.at(-1);
  return (
    <article aria-labelledby="rental-card" className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="rental-card" className="flex items-center gap-2 text-base font-semibold text-fg">
          <CalendarClock className="size-4" aria-hidden="true" /> Booking <span className="tabular">{number}</span>
        </h3>
        {receipt ? <span className="text-sm text-fg-secondary">Receipt <span className="tabular text-fg">{receipt.number}</span></span> : b && <span className="text-sm text-fg-secondary">Nothing paid yet · booking slip</span>}
      </header>
      {loading || !b ? (
        <Skeleton shape="text" lines={3} />
      ) : (
        <>
          <ul className="flex flex-col gap-1 text-sm">
            {b.lines.map((l, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-x-3 tabular">
                <span>
                  {l.qty} × {l.name}
                </span>
                <span className="text-fg-secondary">
                  Pickup {day(l.startDate, { weekday: 'short', day: 'numeric', month: 'short' })} · return {day(l.endDate, { weekday: 'short', day: 'numeric', month: 'short' })} ({diffDays(l.startDate, l.endDate) + 1} days)
                </span>
              </li>
            ))}
          </ul>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 border-t border-line pt-3 text-sm tabular sm:grid-cols-4">
            <Fact label="Rent" value={money(b.rentalTotal)} strong />
            <Fact label="Paid now" value={money(b.paid)} />
            <Fact label="Balance due" value={money(b.balanceDue)} strong={b.balanceDue > 0} />
            {b.depositDue > 0 && <Fact label={b.depositHeld > 0 ? 'Deposit taken' : 'Deposit at pickup'} value={money(b.depositHeld > 0 ? b.depositHeld : b.depositDue)} />}
          </dl>
          {b.balanceDue > 0 && <Alert tone="info">The balance of {money(b.balanceDue)} is due {balanceDueWhen(settings.rental.requireFullPaymentAtPickup)}. Each payment gets its own receipt.</Alert>}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" leftIcon={<Printer className="size-4" />} onClick={onPrint} disabled={!b} disabledReason="Loading the booking">
          {!b ? 'Print' : receipt ? 'Print receipt' : 'Print booking slip'}
        </Button>
        <Button variant="outline" leftIcon={<Mail className="size-4" />} onClick={onEmail} disabled={!b} disabledReason="Loading the booking">
          {!b ? 'Email' : receipt ? 'Email receipt' : 'Email booking slip'}
        </Button>
      </div>
    </article>
  );
}

function Fact({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-fg-subtle">{label}</dt>
      <dd className={strong ? 'text-lg font-semibold text-fg' : 'text-lg text-fg'}>{value}</dd>
    </div>
  );
}

function EmailModal({ email, onClose }: { email: Email; onClose: () => void }) {
  const online = useOnline();
  const { toast } = useToast();
  const [to, setTo] = useState(email.address ?? '');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function send() {
    setSending(true);
    setError(null);
    try {
      const r = await api.orders.email(email.orderId, { to: to.trim() || undefined, receiptId: email.receiptId });
      toast({ tone: 'success', title: `Queued for ${r.to}` });
      onClose();
    } catch (e) {
      setError(isApiError(e, 'VALIDATION_FAILED') ? e.message : errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      size="sm"
      title={email.title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button type="submit" form="email-document" variant="dark" loading={sending} loadingText="Sending" disabled={!online} disabledReason="You’re offline.">
            Send
          </Button>
        </>
      }
    >
      <form
        id="email-document"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <FormField label="Email address" error={error ?? undefined} hint={email.address ? 'The customer’s address. Change it to send elsewhere.' : 'This customer has no email on file.'}>
          <Input type="email" inputMode="email" value={to} onChange={(e) => setTo(e.target.value)} autoFocus />
        </FormField>
      </form>
    </Modal>
  );
}
