'use client';

import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { CalendarClock, CreditCard, Percent, ShieldCheck, ShoppingBag, TriangleAlert, WifiOff } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { MoneyInput } from '@/components/ui/DecimalInput';
import { Modal } from '@/components/ui/Modal';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import { useToast } from '@/components/ui/Toast';
import { useOnline } from '@/hooks/useOnline';
import { invalidate } from '@/hooks/useQuery';
import { balanceDueWhen } from '@/lib/booking-constants';
import { cn } from '@/lib/cn';
import { allocatePayments, staffDiscountLimit, type CartTotals } from '@/lib/pricing';
import { api, errorMessage, isApiError } from '@/services';
import { bookingCreateSchema, type BookingCreateInput } from '@/validators/booking';
import { usePosCart } from '@/stores/usePosCart';
import { PaymentBlock, firstTender, resolveTenders, type TenderState } from './PaymentBlock';
import { usePos } from './PosContext';
import type { LineAvailability } from './useCart';

export interface CheckoutPanelHandle {
  /** F4: check out when ready, otherwise move to the first thing to fix. */
  checkout: () => void;
}

export interface CheckoutPanelProps {
  totals: CartTotals;
  availability: Map<string, LineAvailability>;
  onDiscount: () => void;
  onFocusCustomer: () => void;
  onPickDates: (lineId: string) => void;
  onReloadAvailability: () => void;
}

interface Blocker {
  message: string;
  fix?: () => void;
}

/** How much of the rental is taken at checkout (D-194). Sales are always paid in full. */
type RentalPlan = 'full' | 'advance' | 'later';

const focusById = (id: string) => document.getElementById(id)?.focus();

/** How long the button shows its success check before the confirmation (motion-system: feedback under 600 ms). */
const SUCCESS_MS = 500;

/**
 * Totals, payment and the checkout button (P-03 on the register, D-136). A cart with sale and
 * rental items makes two bills (D-191): the sale bill is paid in full with its own payment, the
 * rental booking takes full rent, an advance or nothing now, plus the deposit if it's taken now.
 */
export const CheckoutPanel = forwardRef<CheckoutPanelHandle, CheckoutPanelProps>(function CheckoutPanel(
  { totals, availability, onDiscount, onFocusCustomer, onPickDates, onReloadAvailability },
  ref
) {
  const { settings, money, isAdmin } = usePos();
  const online = useOnline();
  const { toast } = useToast();
  const lines = usePosCart((s) => s.lines);
  const customer = usePosCart((s) => s.customer);
  const discount = usePosCart((s) => s.discount);
  const wishlist = usePosCart((s) => s.wishlist);
  const ensureKey = usePosCart((s) => s.ensureIdempotencyKey);
  const completeOrder = usePosCart((s) => s.completeOrder);

  const methods = settings.paymentMethods;
  const [saleTenders, setSaleTenders] = useState<TenderState[]>(() => firstTender(methods));
  const [rentalTenders, setRentalTenders] = useState<TenderState[]>(() => firstTender(methods));
  const [plan, setPlan] = useState<RentalPlan>('full');
  const [advance, setAdvance] = useState<number | null>(null);
  const [collectDeposit, setCollectDeposit] = useState(false);
  const [terms, setTerms] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [failure, setFailure] = useState<{ title: string; message: string; retry?: boolean } | null>(null);
  const [announce, setAnnounce] = useState('');
  const failureRef = useRef<HTMLDivElement>(null);

  const hasRental = lines.some((l) => l.mode === 'rental');
  const hasSale = lines.some((l) => l.mode === 'sale');
  const mixed = hasRental && hasSale;
  const when = balanceDueWhen(settings.rental.requireFullPaymentAtPickup);

  /* The rental's share now: full rent, an advance (at least the store minimum, OQ-14) or nothing. */
  const minAdvance = Math.max(0, totals.minPayNow - totals.saleTotal);
  const canLater = minAdvance === 0;
  const activePlan: RentalPlan = plan === 'later' && !canLater ? 'advance' : plan;
  const advanceValue = advance ?? (minAdvance > 0 ? minAdvance : null);
  const rentalNow = activePlan === 'full' ? totals.rentalTotal : activePlan === 'advance' ? Math.min(advanceValue ?? 0, totals.rentalTotal) : 0;
  const depositNow = hasRental && collectDeposit ? totals.depositDue : 0;
  const rentalDue = rentalNow + depositNow;
  const balanceAfter = Math.max(0, totals.rentalTotal - rentalNow);

  const sale = resolveTenders(saleTenders, totals.saleTotal);
  const rental = resolveTenders(rentalTenders, rentalDue);
  const salePaying = hasSale ? sale.paying : 0;
  const rentalPaying = hasRental && rentalDue > 0 ? rental.paying : 0;
  const payingNow = salePaying + rentalPaying;
  const discountLimit = isAdmin ? totals.subtotal : staffDiscountLimit(totals.subtotal, settings.staffMaxDiscountPercent);
  const saleAmountId = 'pos-pay-amount';
  const rentalAmountId = hasSale ? 'pos-rental-amount' : 'pos-pay-amount';
  // With two bills, every payment message says which bill it's about.
  const saleSays = (text: string) => (mixed ? `Sale bill: ${text[0]!.toLowerCase()}${text.slice(1)}` : text);
  const rentalSays = (text: string) => (mixed ? `Rental: ${text[0]!.toLowerCase()}${text.slice(1)}` : text);

  /* What stops checkout, in the order staff would fix it. */
  const blockers: Blocker[] = [];
  const states = lines.map((l) => ({ line: l, a: availability.get(l.id) }));
  const undated = states.filter(({ a }) => a?.state === 'needs-dates');
  const bad = states.filter(({ a }) => a?.state === 'checked' && (a.result.status === 'unavailable' || a.result.status === 'product_unavailable'));
  const checking = states.some(({ a }) => a?.state === 'checking');
  const unknown = states.some(({ a }) => a?.state === 'unknown');
  if (!online) blockers.push({ message: 'You’re offline. Checkout needs a connection; the cart is kept.' });
  if (!lines.length) blockers.push({ message: 'Scan or search to add an item.', fix: () => document.querySelector<HTMLElement>('[data-scan-input]')?.focus() });
  if (undated.length) blockers.push({ message: `Choose dates for ${undated.length} rental ${undated.length === 1 ? 'line' : 'lines'}.`, fix: () => onPickDates(undated[0]!.line.id) });
  if (bad.length) blockers.push({ message: `${bad.length} ${bad.length === 1 ? 'item isn’t' : 'items aren’t'} available. Change the dates or quantity, or remove ${bad.length === 1 ? 'it' : 'them'}.`, fix: () => document.querySelector<HTMLElement>('article[aria-invalid="true"] button')?.focus() });
  if (online && unknown) blockers.push({ message: 'Availability couldn’t be checked.', fix: onReloadAvailability });
  if (hasRental && !customer) blockers.push({ message: 'Add a customer. Rentals need one.', fix: onFocusCustomer });
  if (hasRental && !terms) blockers.push({ message: 'The customer must accept the rental terms.', fix: () => focusById('pos-terms') });
  if (hasSale) {
    const fix = () => focusById(saleAmountId);
    if (sale.paying < totals.saleTotal) blockers.push({ message: saleSays(`Take ${money(totals.saleTotal - sale.paying)} more. Sales are paid in full.`), fix });
    if (sale.paying > totals.saleTotal) blockers.push({ message: saleSays(`That’s ${money(sale.paying - totals.saleTotal)} more than the sale. For cash, enter the handed-over amount under Cash received.`), fix });
    if (sale.cashShort) blockers.push({ message: saleSays('Cash received is less than the cash amount.'), fix });
  }
  if (hasRental) {
    const fixAdvance = () => focusById('pos-advance');
    if (activePlan === 'advance' && !advanceValue) blockers.push({ message: rentalSays('Enter the advance.'), fix: fixAdvance });
    else if (activePlan === 'advance' && advanceValue! < minAdvance) blockers.push({ message: rentalSays(`Take at least ${money(minAdvance)} as an advance.`), fix: fixAdvance });
    else if (activePlan === 'advance' && totals.priced && advanceValue! > totals.rentalTotal) blockers.push({ message: rentalSays('The advance is more than the rent. Choose Full rent.'), fix: fixAdvance });
    if (rentalDue > 0) {
      const fix = () => focusById(rentalAmountId);
      if (rental.paying < rentalDue) blockers.push({ message: rentalSays(`Take ${money(rentalDue - rental.paying)} more, or lower the advance.`), fix });
      if (rental.paying > rentalDue) blockers.push({ message: rentalSays(`That’s ${money(rental.paying - rentalDue)} more than what’s due now. For cash, enter the handed-over amount under Cash received.`), fix });
      if (rental.cashShort) blockers.push({ message: rentalSays('Cash received is less than the cash amount.'), fix });
    }
  }
  if (discount && totals.discount > discountLimit) blockers.push({ message: 'The discount is over your limit. Ask an admin.', fix: onDiscount });
  const ready = blockers.length === 0 && !checking && !submitting && !success && totals.priced;

  function resetPayment() {
    setTerms(false);
    setPlan('full');
    setAdvance(null);
    setCollectDeposit(false);
    setSaleTenders(firstTender(methods));
    setRentalTenders(firstTender(methods));
  }

  async function submit() {
    if (!ready) return;
    setFailure(null);
    const tendered = (r: ReturnType<typeof resolveTenders>) => r.resolved.map((t) => ({ method: t.method, amount: t.value }));
    const payload: BookingCreateInput = {
      customerId: customer?.id,
      lines: lines.map((l, i) =>
        l.mode === 'sale'
          ? { type: 'sale', productId: l.product.id, qty: l.qty, discount: totals.lines[i]!.discount }
          : { type: 'rental', productId: l.product.id, qty: l.qty, startDate: l.startDate!, endDate: l.endDate!, discount: totals.lines[i]!.discount }
      ),
      // Each bill's own tenders (D-191): the sale's in full; the rental's for the deposit taken now, then the rent.
      payments: [
        ...(hasSale ? allocatePayments(tendered(sale), { sale: totals.saleTotal, deposit: 0, rental: 0 }) : []),
        ...(hasRental && rentalDue > 0 ? allocatePayments(tendered(rental), { sale: 0, deposit: depositNow, rental: rentalNow }) : []),
      ],
      wishlistCode: wishlist?.code,
      termsAccepted: hasRental ? terms : false,
      termsVersion: hasRental ? settings.terms.version : undefined,
      discountReason: discount?.reason || undefined,
    };
    // Same schema the handler parses with, before anything leaves the terminal.
    const parsed = bookingCreateSchema.safeParse(payload);
    if (!parsed.success) {
      setFailure({ title: 'Check the order', message: parsed.error.issues[0]!.message });
      return;
    }
    const submittedIds = lines.map((l) => l.id);
    setSubmitting(true);
    try {
      const result = await api.orders.create(payload, { idempotencyKey: ensureKey() });
      void invalidate('pos:');
      setSubmitting(false);
      setSuccess(true);
      setAnnounce([result.sale && `Sale invoice ${result.sale.invoiceNumber} complete.`, result.rental && `Booking ${result.rental.bookingNumber} confirmed.`].filter(Boolean).join(' '));
      window.setTimeout(() => {
        completeOrder([result.sale?.order.id, result.rental?.order.id].filter((id): id is string => Boolean(id)), submittedIds);
        // If something was scanned meanwhile the register stays up for the next sale: start it clean.
        setSuccess(false);
        resetPayment();
      }, SUCCESS_MS);
    } catch (e) {
      setSubmitting(false);
      if (isApiError(e, 'BOOKING_CONFLICT') || isApiError(e, 'STOCK_INSUFFICIENT')) {
        void invalidate('pos:availability:');
        onReloadAvailability();
        setFailure({ title: isApiError(e, 'BOOKING_CONFLICT') ? 'No longer available' : 'Not enough stock', message: `${e.message} The line is marked in the cart: change its dates or quantity, or remove it.` });
        toast({ tone: 'error', title: e.message });
      } else if (isApiError(e, 'PRODUCT_UNAVAILABLE')) {
        void invalidate('pos:');
        setFailure({ title: 'An item can’t be sold or rented', message: e.message });
      } else if (isApiError(e, 'NETWORK')) {
        setFailure({ title: 'Couldn’t reach the server', message: 'Nothing is charged twice: Try again sends the same checkout. The cart is kept.', retry: true });
      } else {
        setFailure({ title: 'Checkout didn’t go through', message: errorMessage(e) });
      }
      window.setTimeout(() => failureRef.current?.focus(), 0);
    }
  }

  useImperativeHandle(ref, () => ({
    checkout() {
      if (ready) return void submit();
      const first = blockers.find((b) => b.fix) ?? blockers[0];
      setAnnounce(first ? first.message : checking ? 'Still checking availability.' : '');
      first?.fix?.();
    },
  }));

  const actionLabel = mixed
    ? `Complete · sale ${money(salePaying)} · ${rentalPaying > 0 ? `rental ${money(rentalPaying)}` : 'reserve rental'}`
    : payingNow > 0
      ? `Take ${money(payingNow)} and complete`
      : hasRental
        ? 'Reserve without payment'
        : 'Complete';
  const rentTotal = totals.priced ? money(totals.rentalTotal) : `${money(totals.rentalTotal)}+`;

  return (
    <section aria-labelledby="checkout-heading" className="flex min-h-0 flex-1 flex-col rounded-lg border border-line bg-surface">
      <h2 id="checkout-heading" className="sr-only">
        Totals and payment
      </h2>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        {/* Totals */}
        <dl className="flex flex-col gap-1 text-sm tabular">
          <Row label="Subtotal" value={money(totals.subtotal)} />
          <div className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-1.5 text-fg-secondary">
              Discount
              {discount?.type === 'percent' && <span>({discount.value / 100}%)</span>}
            </dt>
            <dd className="flex items-center gap-1">
              {totals.discount > 0 && <span className="text-fg">−{money(totals.discount)}</span>}
              <Button
                size="sm"
                variant="ghost"
                lift={false}
                leftIcon={<Percent className="size-3.5" />}
                onClick={onDiscount}
                disabled={!lines.length || (!isAdmin && settings.staffMaxDiscountPercent === 0)}
                disabledReason={!lines.length ? 'Add an item first' : 'Only an admin can give a discount at this store'}
              >
                {discount ? 'Edit' : 'Add'} <kbd className="text-xs text-fg-subtle">F6</kbd>
              </Button>
            </dd>
          </div>
          {totals.taxRate && totals.tax > 0 && <Row label={totals.taxMode === 'inclusive' ? `Includes ${totals.taxRate.label}` : totals.taxRate.label} value={money(totals.tax)} muted={totals.taxMode === 'inclusive'} />}
          <div className="mt-1 flex items-baseline justify-between border-t border-line pt-2">
            <dt className="text-base font-semibold text-fg">Total</dt>
            <dd className="text-2xl font-semibold text-fg" aria-live="polite" aria-atomic="true">
              <span className="sr-only">Total </span>
              {totals.priced ? money(totals.total) : `${money(totals.total)}+`}
            </dd>
          </div>
          {mixed && (
            <>
              <Row label="Sale bill" value={money(totals.saleTotal)} muted />
              <Row label="Rental booking" value={rentTotal} muted />
            </>
          )}
          {!totals.priced && <p className="text-xs text-warning-text">Rental lines without dates aren’t priced yet.</p>}
        </dl>

        {/* Sale bill: paid in full, with its own payment (D-191, OQ-36). */}
        {hasSale && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 flex w-full items-center justify-between gap-2 text-sm font-semibold text-fg">
              <span className="flex items-center gap-1.5">
                {mixed ? <ShoppingBag className="size-4" aria-hidden="true" /> : <CreditCard className="size-4" aria-hidden="true" />} {mixed ? 'Sale bill' : 'Payment'}
              </span>
              {mixed && <span className="tabular">{money(totals.saleTotal)}</span>}
            </legend>
            {mixed && <p className="-mt-1 text-xs text-fg-secondary">Paid in full now, on its own invoice.</p>}
            <PaymentBlock bill={mixed ? 'Sale bill' : undefined} due={totals.saleTotal} tenders={saleTenders} onChange={setSaleTenders} amountId={saleAmountId} />
          </fieldset>
        )}

        {/* Rental booking: full rent, an advance or nothing now (D-194); the deposit apart from the total (D-136). */}
        {hasRental && (
          <div className={cn(mixed && 'border-t border-line pt-3')}>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 flex w-full items-center justify-between gap-2 text-sm font-semibold text-fg">
                <span className="flex items-center gap-1.5">
                  {mixed ? <CalendarClock className="size-4" aria-hidden="true" /> : <CreditCard className="size-4" aria-hidden="true" />} {mixed ? 'Rental booking' : 'Payment'}
                </span>
                {mixed && <span className="tabular">{rentTotal}</span>}
              </legend>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-fg-secondary">Rent now</span>
                <SegmentedControl
                  label="How much rent is paid now"
                  value={activePlan}
                  onValueChange={setPlan}
                  options={[
                    { value: 'full', label: 'Full rent' },
                    { value: 'advance', label: 'Advance' },
                    { value: 'later', label: 'Nothing now', disabled: !canLater, disabledReason: `This store needs an advance of at least ${money(minAdvance)}.` },
                  ]}
                />
              </div>
              {activePlan === 'advance' && (
                <label className="flex max-w-[12rem] flex-col gap-1 text-xs font-medium text-fg-secondary">
                  Advance
                  <MoneyInput id="pos-advance" currency={settings.currency} minorDigits={settings.currencyMinorDigits} locale={settings.locale} value={advanceValue} onValueChange={setAdvance} aria-describedby="pos-advance-hint" />
                  <span id="pos-advance-hint" className="font-normal text-fg-subtle">
                    {minAdvance > 0 ? `At least ${money(minAdvance)}.` : 'Any amount up to the rent.'}
                  </span>
                </label>
              )}

              {totals.depositDue > 0 && (
                <div className="rounded-md border border-line bg-surface-muted p-2.5 text-sm">
                  <p className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium text-fg">
                      <ShieldCheck className="size-4" aria-hidden="true" /> Security deposit
                    </span>
                    <span className="font-semibold tabular text-fg">{money(totals.depositDue)}</span>
                  </p>
                  <p className="text-xs text-fg-secondary">Refundable, not part of the total. {collectDeposit ? 'Collected now.' : 'Collected at pickup.'}</p>
                  <Switch label="Collect the deposit now" checked={collectDeposit} onCheckedChange={setCollectDeposit} onText="Now" offText="At pickup" className="py-0" />
                </div>
              )}

              {rentalDue > 0 ? (
                <PaymentBlock bill={mixed ? 'Rental' : undefined} due={rentalDue} tenders={rentalTenders} onChange={setRentalTenders} amountId={rentalAmountId} />
              ) : (
                <p className="text-sm text-fg-secondary">Nothing is taken for the rental now. The customer gets a booking slip, not a bill.</p>
              )}

              <dl className="flex flex-col gap-0.5 text-sm tabular">
                {rentalDue > 0 && <Row label={mixed ? 'Rental, paying now' : 'Paying now'} value={money(rental.paying)} strong />}
                <Row label={`Balance due ${when}`} value={money(balanceAfter)} />
                {totals.depositDue > 0 && !collectDeposit && <Row label="Deposit due at pickup" value={money(totals.depositDue)} />}
              </dl>
            </fieldset>
          </div>
        )}

        {mixed && (
          <dl className="flex flex-col gap-0.5 border-t border-line pt-2 text-sm tabular">
            <Row label="Taking now, both bills" value={money(payingNow)} strong />
          </dl>
        )}

        {hasRental && (
          <div className="flex flex-col gap-1">
            <Checkbox id="pos-terms" label={`The customer accepts the rental terms (version ${settings.terms.version})`} checked={terms} onChange={(e) => setTerms(e.target.checked)} />
            <Button size="sm" variant="ghost" lift={false} className="self-start" onClick={() => setTermsOpen(true)}>
              Read the terms
            </Button>
          </div>
        )}
      </div>

      {/* Footer: what's left to fix, and the one cherry button on the POS (colour-system). */}
      <div className="flex shrink-0 flex-col gap-2 border-t border-line p-3">
        {failure && (
          <Alert ref={failureRef} tone="error" title={failure.title} action={failure.retry ? <Button size="sm" variant="outline" onClick={() => void submit()}>Try again</Button> : undefined}>
            {failure.message}
          </Alert>
        )}
        {blockers.length > 0 && lines.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm" aria-label="Before checkout">
            {blockers.map((b) => (
              <li key={b.message} className="flex items-start gap-1.5 text-fg-secondary">
                {b.message.startsWith('You’re offline') ? <WifiOff className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />}
                {b.fix ? (
                  <button type="button" onClick={b.fix} className="text-left underline decoration-line-strong underline-offset-2 hover:text-fg">
                    {b.message}
                  </button>
                ) : (
                  <span>{b.message}</span>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="sr-only" aria-live="assertive">
          {announce}
        </p>
        <Button
          size="xl"
          fullWidth
          onClick={() => void submit()}
          disabled={!ready}
          disabledReason={blockers[0]?.message ?? (checking ? 'Checking availability…' : undefined)}
          loading={submitting}
          loadingText="Processing…"
          success={success}
          successText="Done"
          aria-keyshortcuts="F4"
        >
          {actionLabel} <kbd className={cn('ml-1 rounded-sm border px-1 text-xs', ready ? 'border-current' : 'border-line-strong')}>F4</kbd>
        </Button>
      </div>

      <Modal open={termsOpen} onOpenChange={setTermsOpen} title={`Rental terms · version ${settings.terms.version}`} footer={<Button variant="dark" onClick={() => setTermsOpen(false)}>Close</Button>}>
        <p className="whitespace-pre-line text-sm text-fg">{settings.terms.text}</p>
      </Modal>
    </section>
  );
});

function Row({ label, value, muted, strong }: { label: string; value: string; muted?: boolean; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className={muted ? 'text-fg-subtle' : 'text-fg-secondary'}>{label}</dt>
      <dd className={cn(muted ? 'text-fg-subtle' : 'text-fg', strong && 'font-semibold')}>{value}</dd>
    </div>
  );
}
