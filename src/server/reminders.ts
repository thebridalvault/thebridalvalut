import 'server-only';
import type { Types } from 'mongoose';
import { addDays, dateToDay, dayToDate, diffDays, toStoreDay, type IsoDay } from '@/lib/dates';
import { atStoreTime, overdueDueOn, reminderAt } from '@/lib/notifications/schedule';
import { Booking } from '@/models/Booking';
import { Notification } from '@/models/Notification';
import { completeFinishedCleaning } from './booking-transitions';
import { claimOnce } from './counters';
import { dedupeKeys, enqueue, type EnqueueInput } from './notifications/outbox';
import { drainQueue, type DrainResult } from './notifications/worker';
import { getStoreSettings } from './settings';

/*
 * Scheduled customer messages (docs/whatsapp/plan.md §6). POST /api/cron/reminders (hourly, from
 * the external scheduler) puts the day's WhatsApp reminders in the outbox; the worker sends each at
 * its time, outside quiet hours, after checking the booking still needs it.
 *   pickup reminder   reserved bookings, `pickupReminder.daysBefore` days before the first pickup day
 *   return reminder   items out, `returnReminder.daysBefore` days before the day they are due back
 *   overdue reminder  items still out after the due day: daily for `overdue.dailyFor` days, then every
 *                     `overdue.thenEvery` days, at most `overdue.max` in all; the amounts are worked
 *                     out again on the day each one goes
 * Times are store-local. Each reminder has a dedupe key with its day, so a second run (or the daily
 * safety net) adds nothing, and a new pickup or return day makes a new reminder (the old one is
 * dropped by the worker as stale).
 *
 * The daily job (D-339, GET or POST /api/cron/daily from Vercel Cron) ends finished cleaning (T7a)
 * once per store day from 09:00 and, as a safety net for a stopped external scheduler, also makes
 * the reminders and sends what is due.
 */

export const DAILY_HOUR = 9;
const BATCH = 500;
/** Reminders are queued up to this far ahead of their time, so an hourly run never misses one. */
const LOOKAHEAD_MS = 26 * 3_600_000;

interface BookingRow {
  _id: Types.ObjectId;
  orderId: Types.ObjectId;
  customerId?: Types.ObjectId;
  lines: { startDate: Date; endDate: Date; returnedAt?: Date | null }[];
}

export interface ReminderResult {
  /** No reminders while WhatsApp (and the email fallback) is off. */
  off?: boolean;
  today: IsoDay;
  queued: { pickup: number; return: number; overdue: number };
}

const firstStart = (b: BookingRow) => b.lines.reduce((m, l) => (dateToDay(l.startDate) < m ? dateToDay(l.startDate) : m), dateToDay(b.lines[0]!.startDate));
/** The latest end among the lines still out. */
const openEnd = (b: BookingRow) => b.lines.filter((l) => !l.returnedAt).reduce((m, l) => (dateToDay(l.endDate) > m ? dateToDay(l.endDate) : m), '0000-01-01');

export async function createDueReminders(now = new Date()): Promise<ReminderResult> {
  const s = await getStoreSettings({ fresh: true });
  const today = toStoreDay(now, s.timezone);
  const result: ReminderResult = { today, queued: { pickup: 0, return: 0, overdue: 0 } };
  const wa = s.whatsapp;
  if (!wa.enabled && !wa.emailFallback) return { ...result, off: true };
  const horizon = now.getTime() + LOOKAHEAD_MS;
  const t = (n: number) => dayToDate(addDays(today, n));
  const fields = { orderId: 1, customerId: 1, 'lines.startDate': 1, 'lines.endDate': 1, 'lines.returnedAt': 1 };

  const [pickups, out] = await Promise.all([
    Booking.find({ status: 'reserved', 'lines.startDate': { $gte: t(0), $lte: t(wa.pickupReminder.daysBefore + 1) } }, fields).limit(BATCH).lean<BookingRow[]>(),
    Booking.find({ status: 'picked_up', lines: { $elemMatch: { returnedAt: null, endDate: { $lte: t(wa.returnReminder.daysBefore + 1) } } } }, fields).limit(BATCH).lean<BookingRow[]>(),
  ]);

  const items: (EnqueueInput & { kind: keyof ReminderResult['queued'] })[] = [];
  for (const b of pickups) {
    const day = firstStart(b);
    const at = reminderAt(day, wa.pickupReminder.daysBefore, wa.pickupReminder.at, s.timezone);
    // Another line may start earlier than the window (it is today or past): then it's no reminder.
    if (day < today || at.getTime() > horizon) continue;
    items.push({ kind: 'pickup', type: 'pickup_reminder', dedupeKey: dedupeKeys.pickup(b._id, day), bookingId: b._id, orderId: b.orderId, customerId: b.customerId, at });
  }

  const overdue: { b: BookingRow; due: IsoDay }[] = [];
  for (const b of out) {
    const due = openEnd(b);
    if (due < today) {
      overdue.push({ b, due });
      continue;
    }
    const at = reminderAt(due, wa.returnReminder.daysBefore, wa.returnReminder.at, s.timezone);
    if (at.getTime() > horizon) continue;
    items.push({ kind: 'return', type: 'return_reminder', dedupeKey: dedupeKeys.return(b._id, due), bookingId: b._id, orderId: b.orderId, customerId: b.customerId, at });
  }

  if (overdue.length) {
    // How many overdue reminders each booking has had, not counting today's or ones dropped as stale.
    const counts = await Notification.aggregate<{ _id: Types.ObjectId; n: number }>([
      { $match: { type: 'overdue_reminder', bookingId: { $in: overdue.map((o) => o.b._id) }, status: { $ne: 'cancelled' }, dedupeKey: { $not: new RegExp(`:${today}$`) } } },
      { $group: { _id: '$bookingId', n: { $sum: 1 } } },
    ]);
    const sent = new Map(counts.map((c) => [String(c._id), c.n]));
    const at = atStoreTime(today, wa.returnReminder.at, s.timezone);
    for (const { b, due } of overdue) {
      if (!overdueDueOn(diffDays(due, today), sent.get(String(b._id)) ?? 0, wa.overdue)) continue;
      items.push({ kind: 'overdue', type: 'overdue_reminder', dedupeKey: dedupeKeys.overdue(b._id, today), bookingId: b._id, orderId: b.orderId, customerId: b.customerId, at });
    }
  }

  const made = new Set((await enqueue(items, { now })).map((r) => r.dedupeKey));
  for (const i of items) if (made.has(i.dedupeKey)) result.queued[i.kind] += 1;
  return result;
}

export interface DailyResult {
  ran: boolean;
  /** Why the once-a-day part didn't run: before 09:00 store time, or today's run already happened. */
  reason?: 'before_hour' | 'already_ran';
  today: IsoDay;
  /** Bookings whose cleaning ended (T7a). */
  completed: number;
  reminders: ReminderResult;
  queue: DrainResult;
}

/** The hour on the store's clock (0–23). */
export function storeHour(at: Date, timeZone: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(at));
}

export async function runDaily(now = new Date(), opts: { force?: boolean } = {}): Promise<DailyResult> {
  const settings = await getStoreSettings({ fresh: true });
  const today = toStoreDay(now, settings.timezone);
  let ran = false;
  let reason: DailyResult['reason'];
  let completed = 0;
  if (!opts.force && storeHour(now, settings.timezone) < DAILY_HOUR) reason = 'before_hour';
  else if (!opts.force && !(await claimOnce(`cron:daily:${today}`))) reason = 'already_ran';
  else {
    ran = true;
    completed = await completeFinishedCleaning({ force: true });
  }
  // Safety net for the external scheduler: both are idempotent, so running them here too is harmless.
  const reminders = await createDueReminders(now);
  const queue = await drainQueue(now);
  return { ran, ...(reason ? { reason } : {}), today, completed, reminders, queue };
}
