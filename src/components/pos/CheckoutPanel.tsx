'use client';

import { Fragment, forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { CreditCard, Percent, ShieldCheck, TriangleAlert, WifiOff } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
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
import type { BookingCreateInput } from '@/validators/booking';
import { usePosCart } from '@/stores/usePosCart';
import { PaymentBlock, firstTender, resolveTenders, type TenderState } from './PaymentBlock';
import { usePos } from './PosContext';
import { BillTabs, billIds, type BillKind, type BillTab } from './BillTabs';
import { SalesStaffField } from './SalesStaffField';
import { WhatsAppConsentField, whatsappChoiceFor, type WhatsAppChoice } from './WhatsAppConsentField';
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
  onPickAllDates: () => void;
  onReloadAvailability: () => void;
}

interface Blocker {
  message: string;
  /** A few words for the bill's status chip (D-209). */
  short: string;
  /** The bill it's about; none for the whole checkout. */
  bill?: BillKind;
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
/*
 * The checkout schema (and zod with it) stays out of the register's first load (D-215): it loads
 * in the background once the panel is up, long before anyone completes a sale.
 */
const loadCheckoutSchema = () => import('@/validators/booking').then((m) => m.bookingCreateSchema);

export const CheckoutPanel = forwardRef<CheckoutPanelHandle, CheckoutPanelProps>(function CheckoutPanel(
  { totals, availability, onDiscount, onFocusCustomer, onPickDates, onPickAllDates, onReloadAvailability },
  ref
) {
  const { settings, money, isAdmin } = usePos();
  const online = useOnline();
  const { toast } = useToast();
  useEffect(() => {
    const id = window.setTimeout(() => void loadCheckoutSchema(), 1500);
    return () => window.clearTimeout(id);
  }, []);
  const lines = usePosCart((s) => s.lines);
  const customer = usePosCart((s) => s.customer);
  const discount = usePosCart((s) => s.discount);
  const wishlist = usePosCart((s) => s.wishlist);
  const salesStaff = usePosCart((s) => s.salesStaff);
  const ensureKey = usePosCart((s) => s.ensureIdempotencyKey);
  const completeOrder = usePosCart((s) => s.completeOrder);

  const methods = settings.paymentMethods;
  const [saleTenders, setSaleTenders] = useState<TenderState[]>(() => firstTender(methods));
  const [rentalTenders, setRentalTenders] = useState<TenderState[]>(() => firstTender(methods));
  const [plan, setPlan] = useState<RentalPlan>('full');
  const [advance, setAdvance] = useState<number | null>(null);
  const [collectDeposit, setCollectDeposit] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [failure, setFailure] = useState<{ title: string; message: string; retry?: boolean } | null>(null);
  const [announce, setAnnounce] = useState('');
  /* The bill on screen: chosen by staff (a tab, a fix, or focus inside it), else the first that needs work. */
  const [chosenBill, setChosenBill] = useState<BillKind | null>(null);
  // "Send bill and reminders on WhatsApp" (docs/whatsapp): starts from the customer's consent, reset when the customer changes.
  const [wa, setWa] = useState<WhatsAppChoice & { customerId?: string }>(() => ({ ...whatsappChoiceFor(customer), customerId: customer?.id }));
  const waChoice = wa.customerId === customer?.id ? wa : { ...whatsappChoiceFor(customer), customerId: customer?.id };
  const [allBlockers, setAllBlockers] = useState(false);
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

  /* What stops checkout, in the order staff would fix it. A bill's fix first brings its tab up. */
  const toBill = (bill: BillKind, then: () => void) => () => {
    // Show the bill's panel first (committed now), so its field can take focus.
    if (mixed && activeBill !== bill) flushSync(() => setChosenBill(bill));
    then();
  };
  const blockers: Blocker[] = [];
  const states = lines.map((l) => ({ line: l, a: availability.get(l.id) }));
  const undated = states.filter(({ a }) => a?.state === 'needs-dates');
  const bad = states.filter(({ a }) => a?.state === 'checked' && (a.result.status === 'unavailable' || a.result.status === 'product_unavailable'));
  const checking = states.some(({ a }) => a?.state === 'checking');
  const unknown = states.some(({ a }) => a?.state === 'unknown');
  if (!online) blockers.push({ message: 'You’re offline. Checkout needs a connection; the cart is kept.', short: 'Offline' });
  if (!lines.length) blockers.push({ message: 'Scan or search to add an item.', short: 'No items', fix: () => document.querySelector<HTMLElement>('[data-scan-input]')?.focus() });
  if (undated.length) blockers.push({ message: `Choose dates for ${undated.length} rental ${undated.length === 1 ? 'line' : 'lines'}.`, short: 'Dates needed', bill: 'rental', fix: toBill('rental', () => (undated.length > 1 ? onPickAllDates() : onPickDates(undated[0]!.line.id))) });
  if (bad.length) blockers.push({ message: `${bad.length} ${bad.length === 1 ? 'item isn’t' : 'items aren’t'} available. Change the dates or quantity, or remove ${bad.length === 1 ? 'it' : 'them'}.`, short: 'Not available', bill: bad[0]!.line.mode, fix: () => document.querySelector<HTMLElement>('article[aria-invalid="true"] button')?.focus() });
  if (online && unknown) blockers.push({ message: 'Availability couldn’t be checked.', short: 'Not checked', fix: onReloadAvailability });
  if (hasRental && !customer) blockers.push({ message: 'Add a customer. Rentals need one.', short: 'Customer needed', bill: 'rental', fix: toBill('rental', onFocusCustomer) });
  if (hasSale) {
    const fix = toBill('sale', () => focusById(saleAmountId));
    if (sale.paying < totals.saleTotal) blockers.push({ message: saleSays(`Take ${money(totals.saleTotal - sale.paying)} more. Sales are paid in full.`), short: `Take ${money(totals.saleTotal - sale.paying)} more`, bill: 'sale', fix });
    if (sale.paying > totals.saleTotal) blockers.push({ message: saleSays(`That’s ${money(sale.paying - totals.saleTotal)} more than the sale. For cash, enter the handed-over amount under Cash received.`), short: `${money(sale.paying - totals.saleTotal)} over`, bill: 'sale', fix });
    if (sale.cashShort) blockers.push({ message: saleSays('Cash received is less than the cash amount.'), short: 'Cash short', bill: 'sale', fix });
  }
  if (hasRental) {
    const fixAdvance = toBill('rental', () => focusById('pos-advance'));
    if (activePlan === 'advance' && !advanceValue) blockers.push({ message: rentalSays('Enter the advance.'), short: 'Enter the advance', bill: 'rental', fix: fixAdvance });
    else if (activePlan === 'advance' && advanceValue! < minAdvance) blockers.push({ message: rentalSays(`Take at least ${money(minAdvance)} as an advance.`), short: `Advance at least ${money(minAdvance)}`, bill: 'rental', fix: fixAdvance });
    else if (activePlan === 'advance' && totals.priced && advanceValue! > totals.rentalTotal) blockers.push({ message: rentalSays('The advance is more than the rent. Choose Full rent.'), short: 'Advance over the rent', bill: 'rental', fix: fixAdvance });
    if (rentalDue > 0) {
      const fix = toBill('rental', () => focusById(rentalAmountId));
      if (rental.paying < rentalDue) blockers.push({ message: rentalSays(`Take ${money(rentalDue - rental.paying)} more, or lower the advance.`), short: `Take ${money(rentalDue - rental.paying)} more`, bill: 'rental', fix });
      if (rental.paying > rentalDue) blockers.push({ message: rentalSays(`That’s ${money(rental.paying - rentalDue)} more than what’s due now. For cash, enter the handed-over amount under Cash received.`), short: `${money(rental.paying - rentalDue)} over`, bill: 'rental', fix });
      if (rental.cashShort) blockers.push({ message: rentalSays('Cash received is less than the cash amount.'), short: 'Cash short', bill: 'rental', fix });
    }
  }
  if (discount && totals.discount > discountLimit) blockers.push({ message: 'The discount is over your limit. Ask an admin.', short: 'Discount over limit', fix: onDiscount });
  const issueFor = (bill: BillKind) => blockers.find((x) => x.bill === bill)?.short ?? null;
  const activeBill: BillKind = chosenBill ?? (!issueFor('sale') && issueFor('rental') ? 'rental' : 'sale');
  const ready = blockers.length === 0 && !checking && !submitting && !success && totals.priced;

  function resetPayment() {
    setChosenBill(null);
    setAllBlockers(false);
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
      // D-210: no checkbox at the till; the customer signs the terms printed on the booking documents.
      termsAccepted: hasRental,
      termsVersion: hasRental ? settings.terms.version : undefined,
      discountReason: discount?.reason || undefined,
      salesStaffId: salesStaff?.id,
      // Sent only when staff changed it: recorded with the order as consent given at the till.
      ...(customer && settings.whatsapp.enabled && waChoice.touched ? { whatsapp: { optIn: waChoice.optIn, ...(waChoice.optIn && waChoice.other && waChoice.phone.trim() ? { phone: waChoice.phone.trim() } : {}) } } : {}),
    };
    // Same schema the handler parses with, before anything leaves the terminal.
    const parsed = (await loadCheckoutSchema()).safeParse(payload);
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

  // The action on top, what each bill takes underneath (D-191); a part never breaks mid-amount.
  const action: { main: string[]; detail?: string[] } = mixed
    ? { main: ['Complete'], detail: [`Sale ${money(salePaying)} ·`, rentalPaying > 0 ? `rental ${money(rentalPaying)}` : 'reserve rental'] }
    : payingNow > 0
      ? { main: [`Take ${money(payingNow)}`, 'and complete'] }
      : { main: [hasRental ? 'Reserve without payment' : 'Complete'] };
  /* Each bill's own figures (D-209), from the priced lines: gross, its share of the discount, tax. */
  const billFigures = (mode: BillKind) =>
    lines.reduce(
      (n, l, i) => {
        if (l.mode !== mode) return n;
        const p = totals.lines[i]!;
        return { gross: n.gross + (p.gross ?? 0), discount: n.discount + p.discount, tax: n.tax + p.tax };
      },
      { gross: 0, discount: 0, tax: 0 }
    );
  const taxLabel = totals.taxRate ? (totals.taxMode === 'inclusive' ? `Includes ${totals.taxRate.label}` : totals.taxRate.label) : null;
  const rentLabel = totals.priced ? money(totals.rentalTotal) : 'Not priced yet';
  const planText = activePlan === 'full' ? 'Full rent now' : activePlan === 'advance' ? `Advance ${money(advanceValue ?? 0)} now` : 'Nothing now';
  const bills: BillTab[] = [
    { value: 'sale', title: 'Sale invoice', amount: money(totals.saleTotal), summary: 'Paid in full now, on its own invoice', issue: issueFor('sale') },
    {
      value: 'rental',
      title: 'Rental booking',
      amount: rentLabel,
      summary: [planText, totals.depositDue > 0 ? `${money(totals.depositDue)} deposit ${collectDeposit ? 'now' : 'at pickup'}` : null].filter(Boolean).join(' · '),
      issue: issueFor('rental'),
    },
  ];
  // Focus inside a bill's panel keeps it on screen, so a bill turning ready never flips the tab mid-typing.
  const panelProps = (bill: BillKind) =>
    mixed ? { role: 'tabpanel', id: billIds(bill).panel, 'aria-labelledby': billIds(bill).tab, hidden: activeBill !== bill, onFocus: () => setChosenBill(bill), className: cn('flex flex-col gap-3', activeBill !== bill && 'hidden') } : { className: 'flex flex-col gap-3' };

  const billTotals = (mode: BillKind) => {
    const f = billFigures(mode);
    // Until every rental line has dates there's nothing to break down: one line says so.
    const priced = mode === 'sale' || totals.priced;
    return (
      <dl className="flex flex-col gap-1 text-sm tabular">
        {priced && <Row label={mode === 'sale' ? 'Items' : 'Rent'} value={money(f.gross)} />}
        {priced && f.discount > 0 && <Row label="Discount" value={`−${money(f.discount)}`} />}
        {priced && taxLabel && f.tax > 0 && <Row label={taxLabel} value={money(f.tax)} muted={totals.taxMode === 'inclusive'} />}
        <div className={cn('flex items-baseline justify-between', priced && 'border-t border-line pt-1.5')}>
          <dt className="font-semibold text-fg">{mode === 'sale' ? 'Sale total' : 'Rent total'}</dt>
          <dd className="text-lg font-semibold text-fg">{mode === 'sale' ? money(totals.saleTotal) : rentLabel}</dd>
        </div>
        {mode === 'rental' && !totals.priced && <p className="text-xs text-warning-text">Choose dates for every rental line to price the rent.</p>}
      </dl>
    );
  };

  const discountRow = (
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
  );

  /* Sale bill: paid in full, with its own payment (D-191, OQ-36). */
  const saleBill = (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-fg">
        <CreditCard className="size-4" aria-hidden="true" /> Payment
      </legend>
      <PaymentBlock bill={mixed ? 'Sale bill' : undefined} due={totals.saleTotal} tenders={saleTenders} onChange={setSaleTenders} amountId={saleAmountId} />
    </fieldset>
  );

  /* Rental booking: full rent, an advance or nothing now (D-194); the deposit apart from the total (D-136). */
  const rentalBill = (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-fg">
          <CreditCard className="size-4" aria-hidden="true" /> Payment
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
            <p className="text-xs text-fg-secondary">Refundable, not part of the rent. {collectDeposit ? 'Collected now.' : 'Collected at pickup.'}</p>
            <Switch label="Collect the deposit now" checked={collectDeposit} onCheckedChange={setCollectDeposit} onText="Now" offText="At pickup" className="py-0" />
          </div>
        )}

        {rentalDue > 0 ? (
          <PaymentBlock bill={mixed ? 'Rental' : undefined} due={rentalDue} tenders={rentalTenders} onChange={setRentalTenders} amountId={rentalAmountId} />
        ) : (
          <p className="text-sm text-fg-secondary">Nothing is taken for the rental now. The customer gets a booking slip, not a bill.</p>
        )}

        <dl className="flex flex-col gap-0.5 text-sm tabular">
          {mixed && rentalDue > 0 && <Row label="Rental, paying now" value={money(rental.paying)} strong />}
          <Row label={`Balance due ${when}`} value={money(balanceAfter)} />
          {totals.depositDue > 0 && !collectDeposit && <Row label="Deposit due at pickup" value={money(totals.depositDue)} />}
        </dl>
      </fieldset>

      <div className="flex flex-col gap-1">
        <p className="text-xs text-fg-secondary">Rental terms (version {settings.terms.version}) print on the booking documents for the customer to sign.</p>
        <Button size="sm" variant="ghost" lift={false} className="self-start" onClick={() => setTermsOpen(true)}>
          Read the terms
        </Button>
      </div>
    </>
  );

  // The footer names only the next thing to fix; the rest open on request.
  const next = blockers.find((x) => x.fix) ?? blockers[0];
  const others = blockers.filter((x) => x !== next);

  return (
    <section aria-labelledby="checkout-heading" className="flex min-h-0 flex-1 flex-col rounded-lg border border-line bg-surface">
      <h2 id="checkout-heading" className="sr-only">
        Totals and payment
      </h2>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        {mixed ? (
          /* Two bills (D-191, D-209): the cart discount, then one bill at a time. No combined total: nobody pays it. */
          <>
            <dl className="text-sm tabular">{discountRow}</dl>
            <BillTabs bills={bills} value={activeBill} onValueChange={setChosenBill} />
            <div {...panelProps('sale')}>
              {billTotals('sale')}
              {saleBill}
            </div>
            <div {...panelProps('rental')}>
              {billTotals('rental')}
              {rentalBill}
            </div>
          </>
        ) : (
          <>
            <dl className="flex flex-col gap-1 text-sm tabular">
              {totals.priced && <Row label="Subtotal" value={money(totals.subtotal)} />}
              {discountRow}
              {taxLabel && totals.tax > 0 && <Row label={taxLabel} value={money(totals.tax)} muted={totals.taxMode === 'inclusive'} />}
              <div className="mt-1 flex items-baseline justify-between border-t border-line pt-2">
                <dt className="text-base font-semibold text-fg">Total</dt>
                <dd className="text-2xl font-semibold text-fg" aria-live="polite" aria-atomic="true">
                  <span className="sr-only">Total </span>
                  {totals.priced ? money(totals.total) : 'Not priced yet'}
                </dd>
              </div>
              {!totals.priced && <p className="text-xs text-warning-text">Choose dates for every rental line to price the rent.</p>}
            </dl>
            {hasSale && saleBill}
            {hasRental && <div className="flex flex-col gap-3">{rentalBill}</div>}
          </>
        )}

        {customer && settings.whatsapp.enabled && lines.length > 0 && (
          <div className="border-t border-line pt-3">
            <WhatsAppConsentField customer={customer} storeName={settings.storeName} value={waChoice} onChange={(v) => setWa({ ...v, customerId: customer.id })} />
          </div>
        )}

        {/* Who closed the sale, for staff sales (D-207). Optional, never a blocker. */}
        {lines.length > 0 && (
          <div className="border-t border-line pt-3">
            <SalesStaffField />
          </div>
        )}
      </div>

      {/* Footer: what's taken now, the next thing to fix, and the one cherry button on the POS (colour-system). */}
      <div className="flex shrink-0 flex-col gap-2 border-t border-line p-3">
        {failure && (
          <Alert ref={failureRef} tone="error" title={failure.title} action={failure.retry ? <Button size="sm" variant="outline" onClick={() => void submit()}>Try again</Button> : undefined}>
            {failure.message}
          </Alert>
        )}
        {lines.length > 0 && (
          <div className="flex flex-col gap-1 text-sm">
            <p className="flex items-baseline justify-between gap-2 tabular">
              <span className="text-fg-secondary">Taking now</span>
              <span className="text-base font-semibold text-fg" aria-live="polite" aria-atomic="true">
                {money(payingNow)}
              </span>
            </p>
            {mixed && (
              <p className="-mt-1 text-right text-xs text-fg-subtle tabular">
                sale {money(salePaying)} + rental {money(rentalPaying)}
              </p>
            )}
            {next && (
              <div className="flex items-start gap-1.5 text-fg-secondary" aria-label="Before checkout">
                {next.message.startsWith('You’re offline') ? <WifiOff className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />}
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-fg">Next: </span>
                  {next.fix ? (
                    <button type="button" onClick={next.fix} className="text-left underline decoration-line-strong underline-offset-2 hover:text-fg">
                      {next.message}
                    </button>
                  ) : (
                    next.message
                  )}
                </span>
                {others.length > 0 && (
                  <button type="button" aria-expanded={allBlockers} aria-controls="pos-blockers" onClick={() => setAllBlockers((v) => !v)} className="shrink-0 text-xs font-medium text-fg underline decoration-line-strong underline-offset-2">
                    {allBlockers ? 'Hide' : `+${others.length} more`}
                  </button>
                )}
              </div>
            )}
            {allBlockers && others.length > 0 && (
              <ul id="pos-blockers" className="flex flex-col gap-1 pl-6" aria-label="Also before checkout">
                {others.map((x) => (
                  <li key={x.message} className="text-fg-secondary">
                    {x.fix ? (
                      <button type="button" onClick={x.fix} className="text-left underline decoration-line-strong underline-offset-2 hover:text-fg">
                        {x.message}
                      </button>
                    ) : (
                      x.message
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <p className="sr-only" aria-live="assertive">
          {announce}
        </p>
        <Button
          size="xl"
          fullWidth
          wrap
          onClick={() => void submit()}
          disabled={!ready}
          disabledReason={blockers[0]?.message ?? (checking ? 'Checking availability…' : undefined)}
          loading={submitting}
          loadingText="Processing…"
          success={success}
          successText="Done"
          aria-keyshortcuts="F4"
        >
          <span className="flex min-w-0 flex-col items-center">
            <span>
              <Parts parts={action.main} />{' '}
              <kbd className={cn('ml-1 rounded-sm border px-1 align-middle text-xs', ready ? 'border-current' : 'border-line-strong')}>F4</kbd>
            </span>{' '}
            {action.detail && (
              <span className="text-sm font-normal">
                <Parts parts={action.detail} />
              </span>
            )}
          </span>
        </Button>
      </div>

      <Modal open={termsOpen} onOpenChange={setTermsOpen} title={`Rental terms · version ${settings.terms.version}`} footer={<Button variant="dark" onClick={() => setTermsOpen(false)}>Close</Button>}>
        <p className="whitespace-pre-line text-sm text-fg">{settings.terms.text}</p>
      </Modal>
    </section>
  );
});

/** Words joined by spaces; each part stays on one line when the button label wraps. */
function Parts({ parts }: { parts: string[] }) {
  return parts.map((part, i) => (
    <Fragment key={i}>
      {i > 0 && ' '}
      <span className="whitespace-nowrap">{part}</span>
    </Fragment>
  ));
}

function Row({ label, value, muted, strong }: { label: string; value: string; muted?: boolean; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className={muted ? 'text-fg-subtle' : 'text-fg-secondary'}>{label}</dt>
      <dd className={cn(muted ? 'text-fg-subtle' : 'text-fg', strong && 'font-semibold')}>{value}</dd>
    </div>
  );
}
