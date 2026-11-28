import 'server-only';
import mongoose, { type ClientSession, type PipelineStage } from 'mongoose';
import { BLOCKING_STATUSES, DEFAULT_BUFFER_DAYS } from '@/lib/constants';
import { computeBlockWindow, toStoreDay, toUTCDay, type DayLike } from '@/lib/dates';
import { Booking } from '@/models/Booking';
import { Product } from '@/models/Product';
import { StoreSettingsModel } from '@/models/StoreSettings';
import { failures } from './errors';

/*
 * The availability query (B0; CLAUDE.md hard rule). It lives in src/server rather than
 * src/lib/availability.ts because it reads MongoDB; src/lib/availability.ts stays pure and
 * client-safe (the POS cart check uses it in the browser) (D-252).
 *
 *   request window  = [reqStart, reqEnd + the product's buffer]   (the buffer applies to the request too)
 *   blocking line   = status ∈ reserved | picked_up | returned, same product,
 *                     line.blockedFrom ≤ request.blockedUntil ∧ line.blockedUntil ≥ request.blockedFrom
 *   overdue         = a picked-up line past its end that isn't back keeps blocking until
 *                     today + its buffer (D-89), even if its stored window has ended
 *
 * `reserved` sums the quantities of every overlapping line. That is exact for quantity-1 items
 * (one unit can't be in two overlapping bookings). Above 1 it is conservative: two bookings that
 * overlap the request but not each other are both counted, so `available` can be too low, never
 * too high. The exact per-day count is checkCart()/freeByDay() in src/lib/availability.ts, which
 * the checkout transaction (B5) re-runs on the bookings it reads under the product lock.
 */

export interface Availability {
  /** Units that can be rented at all (usableQty: stock less lost or out-of-service units). */
  total: number;
  /** Units held by overlapping blocking bookings. */
  reserved: number;
  available: number;
}

export interface AvailabilityOptions {
  /** Leave this booking out (extending or editing it, T2/T3). */
  excludeBookingId?: string;
  /** The store's today; defaults to now in StoreSettings.timezone. */
  today?: DayLike;
  session?: ClientSession;
}

export async function getAvailability(productId: string, reqStart: DayLike, reqEnd: DayLike, opts: AvailabilityOptions = {}): Promise<Availability> {
  if (!mongoose.isValidObjectId(productId)) throw failures.notFound('That product');
  const product = await Product.findById(productId, { usableQty: 1, bufferDays: 1 }).session(opts.session ?? null).lean();
  if (!product) throw failures.notFound('That product');

  const settings = await StoreSettingsModel.findById('store', { 'rental.defaultBufferDays': 1, timezone: 1 }).session(opts.session ?? null).lean();
  const buffer = product.bufferDays ?? settings?.rental?.defaultBufferDays ?? DEFAULT_BUFFER_DAYS;
  const req = computeBlockWindow(toUTCDay(reqStart), toUTCDay(reqEnd), buffer);
  const today = toUTCDay(opts.today ?? toStoreDay(new Date(), settings?.timezone ?? 'UTC'));
  const pid = new mongoose.Types.ObjectId(productId);

  const pipeline: PipelineStage[] = [
    {
      $match: {
        ...(opts.excludeBookingId && mongoose.isValidObjectId(opts.excludeBookingId) ? { _id: { $ne: new mongoose.Types.ObjectId(opts.excludeBookingId) } } : {}),
        status: { $in: [...BLOCKING_STATUSES] },
        // $elemMatch: every condition must hold for the SAME line, not one line each.
        lines: {
          $elemMatch: {
            productId: pid,
            blockedFrom: { $lte: req.blockedUntil },
            // Its window reaches the request, or it may be an overdue item still out (refined below).
            $or: [{ blockedUntil: { $gte: req.blockedFrom } }, { endDate: { $lt: today }, returnedOn: { $exists: false } }],
          },
        },
      },
    },
    { $unwind: '$lines' },
    { $match: { 'lines.productId': pid, 'lines.blockedFrom': { $lte: req.blockedUntil } } },
    {
      $addFields: {
        effectiveUntil: {
          $cond: [
            { $and: [{ $eq: ['$status', 'picked_up'] }, { $lt: ['$lines.endDate', today] }, { $not: [{ $ifNull: ['$lines.returnedOn', false] }] }] },
            { $max: ['$lines.blockedUntil', { $dateAdd: { startDate: today, unit: 'day', amount: '$lines.bufferDays' } }] },
            '$lines.blockedUntil',
          ],
        },
      },
    },
    { $match: { effectiveUntil: { $gte: req.blockedFrom } } },
    { $group: { _id: null, reserved: { $sum: '$lines.qty' } } },
  ];

  const [row] = await Booking.aggregate<{ reserved: number }>(pipeline).session(opts.session ?? null);
  const reserved = row?.reserved ?? 0;
  return { total: product.usableQty, reserved, available: Math.max(0, product.usableQty - reserved) };
}
