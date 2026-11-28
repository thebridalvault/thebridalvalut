import 'server-only';
import type { Types } from 'mongoose';
import { balanceDueWhen } from '@/lib/booking-constants';
import { addDays, dateToDay, dayToDate, diffDays, storeDayStart, toStoreDay, type IsoDay } from '@/lib/dates';
import type { EmailItem } from '@/lib/email/templates';
import { lateFeeFor } from '@/lib/rental-fees';
import { Booking } from '@/models/Booking';
import { Customer } from '@/models/Customer';
import { Order } from '@/models/Order';
import type { EmailTemplateKey } from '@/lib/email-templates';
import { loadOrderLedger, moneyBook, type BookingRow } from './booking-money';
import { completeFinishedCleaning } from './booking-transitions';
import { claimOnce } from './counters';
import { openField } from './customer-pii';
import { sendEmail, type SendOutcome } from './email';
import { getStoreSettings, type StoredSettings } from './settings';

/*
 * The daily job (D-200, D-236, D-339): GET or POST /api/cron/daily with the CRON_SECRET bearer.
 * Vercel Cron calls it once a day at 04:00 UTC (09:30 India, D-367); it acts once per store day,
 * from 09:00 store time (`Counter cron:daily:<day>`), so an early or repeated call does nothing.
 *   pickup reminder   reserved bookings whose first pickup is tomorrow or the day after
 *   return reminder   items out that are due back tomorrow (or today, if yesterday's run was missed)
 *   overdue notice    items still out after their return date
 *   thank you         rentals returned in the last week, and sales made in the last week (not today)
 * Each email goes at most once per booking (or sale) and kind: the EmailLog row is claimed before
 * the send, so a repeat run, a second instance or a manual trigger can't send it again. Customers
 * with no email on file are skipped. T7a (cleaning over → completed) runs first.
 */

export const DAILY_HOUR = 9;
/** Thank-you emails reach back this far, so a missed day still sends them (and a new deploy doesn't mail the whole history). */
const THANK_YOU_DAYS = 7;
const BATCH = 500;

type Kind = Extract<EmailTemplateKey, 'pickup-reminder' | 'return-reminder' | 'overdue-notice' | 'thank-you'>;

export interface DailyResult {
  ran: boolean;
  /** Why it didn't run: before 09:00 store time, or today's run already happened. */
  reason?: 'before_hour' | 'already_ran';
  today: IsoDay;
  sent: Record<Kind, number>;
  /** Already sent (or being sent) by an earlier run. */
  duplicate: number;
  /** No email on file, or the customer was erased. */
  noAddress: number;
  failed: number;
  /** Bookings whose cleaning ended (T7a). */
  completed: number;
}

/** The hour on the store's clock (0–23). */
export function storeHour(at: Date, timeZone: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(at));
}

const firstStart = (b: BookingRow) => b.lines.reduce((m, l) => (dateToDay(l.startDate) < m ? dateToDay(l.startDate) : m), dateToDay(b.lines[0]!.startDate));
const openLines = (b: BookingRow) => b.lines.filter((l) => !l.returnedAt);
/** The latest end among the lines still out. */
const openEnd = (b: BookingRow) => openLines(b).reduce((m, l) => (dateToDay(l.endDate) > m ? dateToDay(l.endDate) : m), '0000-01-01');
const items = (b: BookingRow): EmailItem[] => b.lines.map((l) => ({ name: l.nameSnapshot, qty: l.qty, mode: 'rent', startDate: dateToDay(l.startDate), endDate: dateToDay(l.endDate) }));

async function addresses(ids: (Types.ObjectId | string | null | undefined)[]): Promise<Map<string, { name: string; email: string }>> {
  const list = [...new Set(ids.filter(Boolean).map(String))];
  if (!list.length) return new Map();
  const rows = await Customer.find({ _id: { $in: list }, anonymisedAt: { $exists: false }, mergedInto: { $exists: false }, emailEnc: { $type: 'string' } }, { name: 1, emailEnc: 1 }).lean<{ _id: Types.ObjectId; name: string; emailEnc: string }[]>();
  const out = new Map<string, { name: string; email: string }>();
  for (const c of rows) {
    const email = openField(String(c._id), 'email', c.emailEnc);
    if (email) out.set(String(c._id), { name: c.name, email });
  }
  return out;
}

export async function runDaily(now = new Date(), opts: { force?: boolean } = {}): Promise<DailyResult> {
  const settings = await getStoreSettings({ fresh: true });
  const today = toStoreDay(now, settings.timezone);
  const result: DailyResult = { ran: false, today, sent: { 'pickup-reminder': 0, 'return-reminder': 0, 'overdue-notice': 0, 'thank-you': 0 }, duplicate: 0, noAddress: 0, failed: 0, completed: 0 };
  if (!opts.force && storeHour(now, settings.timezone) < DAILY_HOUR) return { ...result, reason: 'before_hour' };
  if (!opts.force && !(await claimOnce(`cron:daily:${today}`))) return { ...result, reason: 'already_ran' };
  result.ran = true;

  result.completed = await completeFinishedCleaning({ force: true });

  const tally = (kind: Kind, outcome: SendOutcome | 'no_address') => {
    if (outcome === 'sent') result.sent[kind] += 1;
    else if (outcome === 'duplicate') result.duplicate += 1;
    else if (outcome === 'failed') result.failed += 1;
    else result.noAddress += 1;
  };

  await bookingReminders(today, settings, tally);
  await saleThankYous(today, settings, tally);
  return result;
}

type Tally = (kind: Kind, outcome: SendOutcome | 'no_address') => void;

async function bookingReminders(today: IsoDay, s: StoredSettings, tally: Tally) {
  const t = (n: number) => dayToDate(addDays(today, n));
  const [pickups, out, returned] = await Promise.all([
    Booking.find({ status: 'reserved', 'lines.startDate': { $gte: t(1), $lte: t(2) } }).limit(BATCH).lean<BookingRow[]>(),
    Booking.find({ status: 'picked_up', lines: { $elemMatch: { returnedAt: null, endDate: { $lte: t(1) } } } }).limit(BATCH).lean<BookingRow[]>(),
    Booking.find({ status: { $in: ['returned', 'completed'] }, 'lines.returnedOn': { $gte: t(-THANK_YOU_DAYS), $lte: t(-1) } }).limit(BATCH).lean<BookingRow[]>(),
  ]);
  const all = [...pickups, ...out, ...returned];
  if (!all.length) return;
  const [ledger, to] = await Promise.all([loadOrderLedger([...new Set(all.map((b) => String(b.orderId)))]), addresses(all.map((b) => b.customerId))]);
  const money = moneyBook(ledger);
  const rule = s.rental.lateFee;

  const send = async <K extends Kind>(kind: K, b: BookingRow, data: (name: string) => Parameters<typeof sendEmail<K>>[2]) => {
    const who = to.get(String(b.customerId));
    if (!who) return tally(kind, 'no_address');
    const id = String(b._id);
    tally(kind, await sendEmail(kind, who.email, data(who.name), s, { bookingId: id, orderId: String(b.orderId), dedupeKey: `${kind}:${id}` }));
  };

  for (const b of pickups) {
    const start = firstStart(b);
    // Another line may start earlier (today or before): then the booking isn't "two days away".
    if (start < addDays(today, 1) || start > addDays(today, 2)) continue;
    const m = money.booking(b);
    await send('pickup-reminder', b, (customerName) => ({ customerName, bookingNumber: b.bookingNumber, pickupDate: start, items: items(b), balanceDue: m.balanceDue, balanceWhen: balanceDueWhen(s.rental.requireFullPaymentAtPickup), depositDue: Math.max(0, m.depositDue - m.depositTaken) }));
  }

  for (const b of out) {
    const due = openEnd(b);
    if (due < today) {
      const lateFeeSoFar = openLines(b).reduce((n, l) => n + lateFeeFor({ unitPrice: l.unitPrice, qty: l.qty, endDate: dateToDay(l.endDate) }, today, rule).fee, 0);
      await send('overdue-notice', b, (customerName) => ({ customerName, bookingNumber: b.bookingNumber, returnDate: due, daysLate: diffDays(due, today), items: items(b), lateFeeSoFar, lateFee: rule }));
    } else if (due <= addDays(today, 1)) {
      await send('return-reminder', b, (customerName) => ({ customerName, bookingNumber: b.bookingNumber, returnDate: due, items: items(b), lateFee: rule }));
    }
  }

  for (const b of returned) {
    // Thank you once everything is back; a booking with a line still out isn't here (status returned = all back).
    await send('thank-you', b, (customerName) => ({ customerName, reference: b.bookingNumber, kind: 'rental', reviewUrl: s.emailSender.reviewUrl || undefined }));
  }
}

async function saleThankYous(today: IsoDay, s: StoredSettings, tally: Tally) {
  const from = storeDayStart(addDays(today, -THANK_YOU_DAYS), s.timezone);
  const until = storeDayStart(today, s.timezone);
  const sales = await Order.find({ kind: 'sale', status: { $ne: 'void' }, customerId: { $exists: true, $ne: null }, createdAt: { $gte: from, $lt: until } }, { number: 1, customerId: 1 })
    .limit(BATCH)
    .lean<{ _id: Types.ObjectId; number: string; customerId: Types.ObjectId }[]>();
  if (!sales.length) return;
  const to = await addresses(sales.map((o) => o.customerId));
  for (const o of sales) {
    const who = to.get(String(o.customerId));
    if (!who) {
      tally('thank-you', 'no_address');
      continue;
    }
    const id = String(o._id);
    tally('thank-you', await sendEmail('thank-you', who.email, { customerName: who.name, reference: o.number, kind: 'sale', reviewUrl: s.emailSender.reviewUrl || undefined }, s, { orderId: id, dedupeKey: `thank-you:${id}` }));
  }
}
