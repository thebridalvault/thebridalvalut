/*
 * Checks the after-the-sale rules (Phase 7):
 *   1. The pure fee maths (src/lib/rental-fees.ts) on worked examples.
 *   2. The action matrix (src/lib/booking-actions.ts) against booking-state-machine.md §3.
 *   3. The mock handlers end to end on the seed: reserved → picked up → returned → completed,
 *      idempotent replays, extension into a conflict (blocked, with the latest possible end),
 *      a late partial return with damage (fees, deposit netting, E3 collision), cancel, and the
 *      §6 invariants afterwards (no double-booking on stored windows, every status change
 *      audited, deposit refunded ≤ deposit taken).
 *   4. Phase 8c: a receipt per payment event (none for a refund-only return, none on a replay) and
 *      unpaid rent settled at return, from the deposit first (D-192, D-196).
 * Mock auth reads a cookie, so a minimal `document` stands in for the browser.
 * Run: npm run check:bookings
 */
import { bookingActionState, BOOKING_ACTIONS, type ActionContext, type BookingAction } from '../src/lib/booking-actions';
import { BOOKING_STATUSES, BLOCKING_STATUSES, type BookingStatus } from '../src/lib/booking-status';
import { addDays } from '../src/lib/day';
import { extensionFeeFor, lateFeeFor, settleReturn, suggestDepositRefund } from '../src/lib/rental-fees';
import { MOCK_SESSION_COOKIE, encodeSession } from '../src/lib/auth/mock-cookie';
import { isApiError } from '../src/services/errors';

const problems: string[] = [];
let checks = 0;
const expect = (name: string, cond: boolean, detail = '') => {
  checks += 1;
  if (!cond) problems.push(`${name}${detail ? ` (${detail})` : ''}`);
};
const eq = (name: string, got: unknown, want: unknown) => expect(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

/* ---------- 1. fee maths ---------- */
const flat = { type: 'per_day_flat' as const, value: 100_000, graceDays: 0 };
const line = { unitPrice: 4_500_000, qty: 1, endDate: '2026-11-10', priceUnit: 'per_rental' as const, rentalDays: 3 };
eq('on time: no late fee', lateFeeFor(line, '2026-11-10', flat).fee, 0);
eq('3 days late × flat fee', lateFeeFor(line, '2026-11-13', flat), { lateDays: 3, billableDays: 3, perDay: 100_000, fee: 300_000 });
eq('grace days come off first', lateFeeFor(line, '2026-11-13', { ...flat, graceDays: 1 }).fee, 200_000);
eq('percent of the rental price per day', lateFeeFor(line, '2026-11-12', { type: 'per_day_percent', value: 1000, graceDays: 0 }).fee, 900_000);
eq('per-day item: daily rate × extra days × qty', extensionFeeFor({ unitPrice: 350_000, qty: 2, priceUnit: 'per_day', rentalDays: 3 }, 2), 1_400_000);
eq('per-rental item: pro rata of the booked days', extensionFeeFor(line, 2), 3_000_000);
eq('deposit − fees − charges', suggestDepositRefund({ held: 2_500_000, returnedDeposit: 2_500_000, finalReturn: true, charges: 300_000 }), { refundable: 2_500_000, charges: 300_000, suggested: 2_200_000, owed: 0 });
eq('charges over the deposit are owed', suggestDepositRefund({ held: 2_500_000, returnedDeposit: 2_500_000, finalReturn: true, charges: 3_000_000 }).owed, 500_000);
eq('partial return refunds only the returned items’ deposit', suggestDepositRefund({ held: 3_700_000, returnedDeposit: 1_200_000, finalReturn: false, charges: 100_000 }).suggested, 1_100_000);
eq('ledger: the rest of the deposit pays the charges', settleReturn({ refundable: 2_500_000, charges: 300_000, refund: 2_200_000 }), { refund: 2_200_000, offset: 300_000, owed: 0, keptAsDeposit: 0 });
eq('ledger: refunding more leaves the charges owed', settleReturn({ refundable: 2_500_000, charges: 300_000, refund: 2_500_000 }), { refund: 2_500_000, offset: 0, owed: 300_000, keptAsDeposit: 0 });

/* ---------- 2. action matrix (§3) ---------- */
const today = '2026-11-09';
const base: ActionContext = { status: 'reserved', role: 'staff', today, startDate: today, endDate: addDays(today, 2), blockedUntil: addDays(today, 4), earlyPickupDays: 0, balanceDue: 100, refundable: 100, depositHeld: 0, online: true };
const allowedIn: Record<BookingAction, BookingStatus[]> = {
  pickup: ['reserved'],
  return: ['picked_up'],
  complete: ['returned'],
  extend: ['reserved', 'picked_up'],
  cancel: ['reserved'],
  notes: [...BOOKING_STATUSES],
  payment: BOOKING_STATUSES.filter((s) => s !== 'cancelled'),
  refund: [],
};
for (const status of BOOKING_STATUSES) {
  for (const action of BOOKING_ACTIONS) {
    const st = bookingActionState(action, { ...base, status });
    expect(`${action} on ${status}`, st.allowed === allowedIn[action].includes(status), `allowed=${st.allowed}`);
    if (!st.allowed) expect(`${action} on ${status} says why`, Boolean(st.reason));
    expect(`${action} on ${status} offline is refused`, !bookingActionState(action, { ...base, status, online: false }).allowed);
  }
}
expect('no transition out of cancelled or completed', (['cancelled', 'completed'] as const).every((s) => (['pickup', 'return', 'complete', 'extend', 'cancel'] as const).every((a) => !bookingActionState(a, { ...base, status: s }).allowed)));
expect('pickup before the start is refused', !bookingActionState('pickup', { ...base, startDate: addDays(today, 1) }).allowed);
expect('early pickup days move the earliest day', bookingActionState('pickup', { ...base, startDate: addDays(today, 1), earlyPickupDays: 1 }).allowed);
expect('staff cannot cancel after the start day', !bookingActionState('cancel', { ...base, startDate: addDays(today, -1) }).allowed);
expect('admin can cancel after the start day', bookingActionState('cancel', { ...base, role: 'admin', startDate: addDays(today, -1) }).allowed);
expect('admin can refund what was paid', bookingActionState('refund', { ...base, role: 'admin' }).allowed);
expect('picked-up cannot be cancelled', !bookingActionState('cancel', { ...base, status: 'picked_up', role: 'admin' }).allowed);

/* ---------- 3. mock handlers end to end ---------- */
const cookie = { value: '' };
(globalThis as unknown as { document: { cookie: string } }).document = {
  get cookie() {
    return cookie.value;
  },
  set cookie(v: string) {
    cookie.value = v.split(';')[0]!;
  },
};
const signIn = (id: string, name: string, role: 'admin' | 'staff') => {
  cookie.value = `${MOCK_SESSION_COOKIE}=${encodeSession({ user: { id, name, email: `${role}@bridalvault.test`, role }, expires: new Date(Date.now() + 3_600_000).toISOString() })}`;
};

async function rejects(name: string, p: Promise<unknown>, code: string) {
  try {
    await p;
    expect(name, false, `expected ${code}, it succeeded`);
  } catch (e) {
    expect(name, isApiError(e, code), `got ${isApiError(e) ? e.code : String(e)}`);
  }
}

async function run() {
  const { mockBookings: api } = await import('../src/services/mock/bookings');
  const { mockDb, bookingMoney } = await import('../src/services/mock/db');
  const { findDoubleBookings } = await import('../src/services/mock/availability');
  const { oid } = await import('../src/services/mock/fixtures');
  const STAFF = oid(1, 3);
  const ADMIN = oid(1, 1);
  signIn(STAFF, 'Priya Sharma', 'staff');
  const db = mockDb();
  const t = db.today;
  const byCustomer = (name: string, status: BookingStatus) => db.bookings.find((b) => b.status === status && db.customers.find((c) => c.id === b.customerId)?.name === name)!;
  const key = (() => {
    let n = 0;
    return () => `check-${++n}`;
  })();

  /* Reserved → picked up → returned → completed (Tanvi: maroon lehenga + 2 jhumkas, pickup today, advance paid). */
  const tanvi = byCustomer('Tanvi Deshmukh', 'reserved');
  const before = bookingMoney(tanvi);
  await rejects('pickup needs the ID check', api.pickup(tanvi.id, { checklist: { idChecked: false } }, { idempotencyKey: key() }), 'VALIDATION_FAILED');
  await rejects('pickup with the balance unpaid is refused', api.pickup(tanvi.id, { checklist: { idChecked: true } }, { idempotencyKey: key() }), 'PICKUP_BALANCE_DUE');
  await rejects('staff cannot override the balance', api.pickup(tanvi.id, { checklist: { idChecked: true }, overrideBalance: true, overrideReason: 'Pays tomorrow' }, { idempotencyKey: key() }), 'FORBIDDEN');
  const pickupKey = key();
  const payments = [{ kind: 'rental' as const, method: 'UPI', amount: before.balanceDue }, { kind: 'deposit' as const, method: 'Cash', amount: before.depositDue }];
  const picked = await api.pickup(tanvi.id, { checklist: { idChecked: true }, payments }, { idempotencyKey: pickupKey });
  eq('picked up', picked.booking.status, 'picked_up');
  eq('balance paid at pickup', picked.booking.balanceDue, 0);
  eq('deposit held', picked.booking.depositHeld, before.depositDue);
  const paymentCount = db.payments.length;
  const replay = await api.pickup(tanvi.id, { checklist: { idChecked: true }, payments }, { idempotencyKey: pickupKey });
  eq('a replay returns the first answer', replay.booking.status, 'picked_up');
  eq('a replay records nothing new', db.payments.length, paymentCount);
  expect('pickup payments get one receipt', /^RCP-\d{4}-\d{6}$/.test(picked.receipt?.number ?? ''), picked.receipt?.number);
  eq('the receipt totals what was taken', picked.receipt?.total, before.balanceDue + before.depositDue);
  eq('both pickup payments are on it', picked.payments.filter((p) => p.receiptNumber === picked.receipt?.number).length, 2);
  eq('a replay issues no second receipt', replay.receipt?.number, picked.receipt?.number);
  const receiptCount = db.receipts.length;

  const maroonLine = tanvi.lines.findIndex((l) => l.name.startsWith('Maroon'));
  const quote = await api.extend(tanvi.id, { dryRun: true, newEndDate: addDays(tanvi.lines[maroonLine]!.endDate, 1) });
  expect('extension dry run prices the extra day', quote.quote.fee > 0 && quote.quote.extraDays === 1, JSON.stringify(quote.quote));
  try {
    await api.extend(tanvi.id, { dryRun: true, newEndDate: addDays(t, 20) });
    expect('extending into the next maroon booking is blocked', false);
  } catch (e) {
    expect('extending into the next maroon booking is blocked', isApiError(e, 'BOOKING_CONFLICT'));
    const d = isApiError(e) ? (e.details as { latestEnd: string; currentEnd: string; lines: { productName: string; conflicts: { customerName?: string }[] }[] }) : null;
    eq('latest possible end leaves the cleaning days before the next booking', d?.latestEnd, addDays(t, 9));
    expect('the conflict names the other booking', Boolean(d?.lines.some((l) => l.conflicts.some((c) => c.customerName === 'Pallavi Hegde'))), JSON.stringify(d?.lines));
  }

  const back = await api.return(tanvi.id, { returnDate: t, lines: tanvi.lines.map((_, lineIndex) => ({ lineIndex, condition: 'good' as const })), depositRefund: { amount: before.depositDue, method: 'Cash' } }, { idempotencyKey: key() });
  eq('returned', back.booking.status, 'returned');
  eq('on time: no late fee', back.quote.lateFees, 0);
  eq('deposit refunded in full', back.booking.depositHeld, 0);
  eq('a refund-only return issues no receipt', [back.receipt, db.receipts.length], [undefined, receiptCount]);
  expect('window = return + buffer', back.booking.lines.every((l) => l.blockedUntil === addDays(t, l.bufferDays)));
  await rejects('marking cleaned early needs a reason', api.complete(tanvi.id, {}), 'VALIDATION_FAILED');
  const done = await api.complete(tanvi.id, { note: 'Steamed and checked same day' });
  eq('completed', done.booking.status, 'completed');
  expect('history has every step', ['booking.create', 'booking.pickup', 'booking.return', 'booking.complete'].every((a) => done.audit.some((x) => x.action === a)), done.audit.map((a) => a.action).join(','));
  await rejects('nothing happens after completed', api.pickup(tanvi.id, { checklist: { idChecked: true } }, { idempotencyKey: key() }), 'INVALID_TRANSITION');

  /* Extension with no room at all (Kritika's polki choker; Ritu has it next). */
  const kritika = byCustomer('Kritika Bose', 'picked_up');
  try {
    await api.extend(kritika.id, { newEndDate: addDays(kritika.lines[0]!.endDate, 2) }, { idempotencyKey: key() });
    expect('polki extension is blocked', false);
  } catch (e) {
    const d = isApiError(e, 'BOOKING_CONFLICT') ? (e.details as { latestEnd: string; currentEnd: string }) : null;
    expect('polki extension is blocked and cannot move at all', Boolean(d && d.latestEnd === d.currentEnd), JSON.stringify(d));
  }

  /* Late partial return with damage (Aditi: ruby 3 days late + kundan). E3: Sneha has the ruby tomorrow. */
  const aditi = byCustomer('Aditi Rao', 'picked_up');
  const ruby = aditi.lines.findIndex((l) => l.name.startsWith('Ruby'));
  const held = bookingMoney(aditi).depositHeld;
  const dry = await api.return(aditi.id, { dryRun: true, returnDate: t, lines: [{ lineIndex: ruby, condition: 'damaged', damageNotes: 'Torn hem, 10 cm', damageCharge: 500_000 }] });
  eq('late fee per late line', dry.quote.lateFees, db.settings.rental.lateFee.value * 3);
  eq('partial: only the ruby deposit is refundable', dry.quote.refundable, aditi.lines[ruby]!.depositAmount);
  eq('suggested = deposit − late fee − damage', dry.quote.suggestedRefund, aditi.lines[ruby]!.depositAmount - dry.quote.lateFees - 500_000);
  await rejects('staff cannot waive a late fee', api.return(aditi.id, { returnDate: t, lines: [{ lineIndex: ruby, condition: 'good' }], lateFeeOverride: { amount: 0, reason: 'Goodwill' } }, { idempotencyKey: key() }), 'FORBIDDEN');
  await rejects('an adjusted refund needs a reason', api.return(aditi.id, { returnDate: t, lines: [{ lineIndex: ruby, condition: 'damaged', damageNotes: 'Torn hem, 10 cm', damageCharge: 500_000 }], depositRefund: { amount: 1_000, method: 'Cash' } }, { idempotencyKey: key() }), 'VALIDATION_FAILED');
  await rejects('refund above the deposit is refused', api.return(aditi.id, { returnDate: t, lines: [{ lineIndex: ruby, condition: 'good' }], depositRefund: { amount: held + 1, method: 'Cash' }, adjustReason: 'test' }, { idempotencyKey: key() }), 'DEPOSIT_REFUND_EXCEEDS_HELD');
  const partial = await api.return(aditi.id, { returnDate: t, lines: [{ lineIndex: ruby, condition: 'damaged', damageNotes: 'Torn hem, 10 cm', damageCharge: 500_000 }], depositRefund: { amount: dry.quote.suggestedRefund, method: 'UPI' } }, { idempotencyKey: key() });
  eq('partial return keeps it picked up', partial.booking.status, 'picked_up');
  eq('deposit left = the kundan deposit', partial.booking.depositHeld, held - aditi.lines[ruby]!.depositAmount);
  eq('fees paid from the deposit: nothing owed', partial.booking.balanceDue, 0);
  expect('E3: the collision with Sneha’s booking is reported', partial.nextBookingConflicts.some((c) => c.booking.customerName === 'Sneha Kapoor'), JSON.stringify(partial.nextBookingConflicts.map((c) => c.booking.customerName)));
  const rubyProduct = db.products.find((p) => p.id === aditi.lines[ruby]!.productId)!;
  eq('E5: the damaged unit is out of service', [rubyProduct.status, rubyProduct.usableQty], ['out_of_service', 0]);

  /* Unpaid rent at return (Fatima: an advance only, the balance left for the return, D-195/D-196). */
  const fatima = byCustomer('Fatima Ansari', 'picked_up');
  const owing = bookingMoney(fatima);
  const all = fatima.lines.map((_, lineIndex) => ({ lineIndex, condition: 'good' as const }));
  expect('Fatima still owes rent and has a deposit held', owing.balanceDue > 0 && owing.depositHeld > 0, `${owing.balanceDue} / ${owing.depositHeld}`);
  const fq = (await api.return(fatima.id, { dryRun: true, returnDate: t, lines: all })).quote;
  eq('the quote carries the unpaid rent', fq.rentDue, owing.balanceDue);
  eq('suggested refund = deposit − unpaid rent − fees', fq.suggestedRefund, Math.max(0, fq.refundable - fq.rentDue - fq.lateFees));
  eq('what the deposit can’t cover is owed', fq.owed, Math.max(0, fq.rentDue + fq.lateFees - fq.refundable));
  await rejects('collecting more than is owed is refused', api.return(fatima.id, { returnDate: t, lines: all, depositRefund: fq.suggestedRefund ? { amount: fq.suggestedRefund, method: 'Cash' } : undefined, payments: [{ kind: 'rental', method: 'Cash', amount: fq.owed + 1 }] }, { idempotencyKey: key() }), 'PAYMENT_EXCEEDS_BALANCE');
  const fback = await api.return(fatima.id, { returnDate: t, lines: all, depositRefund: fq.suggestedRefund ? { amount: fq.suggestedRefund, method: 'Cash' } : undefined, payments: fq.owed ? [{ kind: 'rental', method: 'UPI', amount: fq.owed }] : [] }, { idempotencyKey: key() });
  eq('the rent is settled at return', fback.booking.balanceDue, 0);
  const offsetRent = fback.payments.filter((p) => p.kind === 'rental' && p.method === 'Deposit offset').reduce((n, p) => n + p.amount, 0);
  eq('the deposit pays the rent first', offsetRent, Math.min(fq.refundable - fq.suggestedRefund, fq.rentDue));
  eq('a receipt only when money was collected', Boolean(fback.receipt), fq.owed > 0);
  if (fback.receipt) expect('the offset is never on the receipt', fback.receipt.payments.every((p) => p.method !== 'Deposit offset'));

  /* Cancel (Gauri: champagne gown in 9 days, paid in full). */
  const gauri = byCustomer('Gauri Kulkarni', 'reserved');
  const paid = bookingMoney(gauri).paid;
  await rejects('refund above what was paid is refused', api.cancel(gauri.id, { reason: 'customer_request', refunds: [{ kind: 'refund', amount: paid + 1, method: 'UPI' }] }, { idempotencyKey: key() }), 'REFUND_EXCEEDS_PAID');
  await rejects('"other" needs details', api.cancel(gauri.id, { reason: 'other' }, { idempotencyKey: key() }), 'VALIDATION_FAILED');
  const cancelled = await api.cancel(gauri.id, { reason: 'customer_request', refunds: [{ kind: 'refund', amount: paid, method: 'UPI' }] }, { idempotencyKey: key() });
  eq('cancelled', cancelled.booking.status, 'cancelled');
  await rejects('a cancelled booking can’t be picked up', api.pickup(gauri.id, { checklist: { idChecked: true } }, { idempotencyKey: key() }), 'INVALID_TRANSITION');
  await rejects('a picked-up booking can’t be cancelled', api.cancel(kritika.id, { reason: 'store_error' }, { idempotencyKey: key() }), 'INVALID_TRANSITION');
  signIn(ADMIN, 'Meera Krishnan', 'admin');

  /* §6 invariants on the whole mock DB after all of that. */
  // E3: a late return is saved even when it runs into the next booking; that overlap is reported, never silent.
  const reported = new Set([aditi.id, ...partial.nextBookingConflicts.map((c) => c.booking.id)]);
  eq('no double-booking on stored windows except reported late-return collisions', findDoubleBookings(db.products, db.bookings).filter((p) => ![...reported].some((id) => p.includes(id))), []);
  for (const b of db.bookings) {
    const m = bookingMoney(b);
    const taken = db.payments.filter((p) => p.bookingId === b.id && p.kind === 'deposit').reduce((n, p) => n + p.amount, 0);
    expect(`deposit refunded ≤ taken (${b.id})`, m.depositRefunded <= taken, `${m.depositRefunded} > ${taken}`);
    expect(`deposit held never negative (${b.id})`, m.depositHeld >= 0, String(m.depositHeld));
    expect(`blockedUntil ≥ blockedFrom (${b.id})`, b.lines.every((l) => l.blockedUntil >= l.blockedFrom));
  }
  const touched = [tanvi, aditi, gauri, fatima];
  for (const b of touched) {
    const statusChanges = db.audit.filter((a) => a.entityId === b.id && a.action.startsWith('booking.') && a.action !== 'booking.notes').length;
    expect(`every status change audited (${b.id})`, statusChanges >= 2);
  }
  expect('blocking statuses unchanged', BLOCKING_STATUSES.join() === 'reserved,picked_up,returned');
}

void run().then(() => {
  if (problems.length) {
    console.error(`✗ ${problems.length} of ${checks} booking checks failed:\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(`✓ Booking rules: ${checks} checks passed (fees, action matrix, pickup → return → cleaned, extension conflicts, late partial return with damage, cancel, unpaid rent at return, receipts, invariants).`);
});
