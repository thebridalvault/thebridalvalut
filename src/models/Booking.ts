import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { CANCEL_REASONS, RETURN_CONDITIONS } from '@/lib/booking-constants';
import { STORED_BOOKING_STATUSES } from '@/lib/constants';
import { addDays, computeBlockWindow } from '@/lib/dates';
import { RENTAL_PRICE_UNITS } from '@/validators/product';
import { dayRequired, defineModel, day, moneyRequired, ref } from './_shared';

/*
 * A rental (docs/backend/booking-state-machine.md). Blocking windows live on the lines (D-07)
 * with the price, deposit and buffer snapshotted at booking (D-21). The overlap query
 *   status ∈ BLOCKING_STATUSES ∧ blockedFrom ≤ req.blockedUntil ∧ blockedUntil ≥ req.blockedFrom
 * runs on the compound index below (all fields share the `lines` array, so it's a valid multikey).
 *
 * blockedFrom / blockedUntil are DERIVED by the pre-validate hook, never set by handlers (B0):
 *   blockedFrom  = startDate, or pickedUpOn when the items left early (T4 early pickup)
 *   blockedUntil = endDate + bufferDays          (reserved, out; extend moves endDate)
 *                = returnedOn + bufferDays       (returned line: early shrinks, late grows; D-09, D-10)
 *                = returnedOn                    (lost: no cleaning)
 *                = min(that, completedOn)        (cleaning ended early, T7)
 * and never before blockedFrom. Sales aren't bookings: a mixed cart's sale lines are their own
 * order (D-191), so a booking line is always a rental with dates.
 */
const lineSchema = new Schema(
  {
    productId: { ...ref('Product'), required: true },
    nameSnapshot: { type: String, required: true },
    qty: { type: Number, required: true, min: 1 },
    unitPrice: moneyRequired,
    depositAmount: moneyRequired,
    bufferDays: { type: Number, required: true, min: 0 },
    priceUnit: { type: String, enum: RENTAL_PRICE_UNITS, required: true },
    rentalDays: { type: Number, required: true, min: 1 },
    lineTotal: moneyRequired,
    startDate: dayRequired,
    endDate: dayRequired,
    blockedFrom: dayRequired,
    blockedUntil: dayRequired,
    returnedAt: Date,
    /** The store day the line came back (set by the return handler, B5). */
    returnedOn: day,
    condition: { type: String, enum: RETURN_CONDITIONS },
  },
  { _id: false }
);

const bookingSchema = new Schema(
  {
    bookingNumber: { type: String, required: true },
    orderId: { ...ref('Order'), required: true },
    customerId: { ...ref('Customer'), required: true },
    status: { type: String, enum: STORED_BOOKING_STATUSES, required: true },
    lines: { type: [lineSchema], required: true, validate: { validator: (v: unknown[]) => v.length > 0, message: 'A booking needs a line.' } },
    extensions: {
      type: [new Schema({ fromEnd: day, toEnd: day, by: ref('User'), at: Date, fee: moneyRequired }, { _id: false })],
      default: [],
    },
    pickup: {
      type: new Schema(
        { at: Date, by: ref('User'), idChecked: Boolean, idNote: String, photoKeys: { type: [String], default: [] }, note: String, overrideReason: String },
        { _id: false }
      ),
      default: undefined,
    },
    cancellation: {
      type: new Schema({ at: Date, by: ref('User'), reason: { type: String, enum: CANCEL_REASONS }, note: String }, { _id: false }),
      default: undefined,
    },
    backdate: { type: new Schema({ by: ref('User'), reason: String }, { _id: false }), default: undefined },
    notes: { type: String, maxlength: 1000 },
    /** The store day of an early pickup (before the start day): the window then starts here (T4). */
    pickedUpOn: day,
    completedAt: Date,
    /** The store day cleaning was marked done (T7); caps every line's window. */
    completedOn: day,
    /** Derived: Σ lines.lineTotal (rent before order-level discount and tax) and Σ lines.depositAmount. */
    rentalTotal: { type: Number, default: 0 },
    depositTotal: { type: Number, default: 0 },
    createdBy: { ...ref('User'), required: true },
  },
  { timestamps: true }
);
bookingSchema.pre('validate', function () {
  for (const line of this.lines) {
    if (!line.startDate || !line.endDate) continue; // required validators report it
    if (line.endDate < line.startDate) {
      this.invalidate('lines', 'The end day must be on or after the start day.');
      continue;
    }
    if (this.isNew) {
      // Snapshots (D-154): the days booked and the priced line total, fixed at checkout.
      line.rentalDays = Math.round((line.endDate.getTime() - line.startDate.getTime()) / 86_400_000) + 1;
      if (line.lineTotal === undefined || line.lineTotal === null) line.lineTotal = line.unitPrice * line.qty * (line.priceUnit === 'per_day' ? line.rentalDays : 1);
    }
    const from = this.pickedUpOn && this.pickedUpOn < line.startDate ? this.pickedUpOn : line.startDate;
    let until: Date;
    if (line.returnedOn) until = line.condition === 'lost' ? line.returnedOn : addDays(line.returnedOn, line.bufferDays);
    else until = computeBlockWindow(line.startDate, line.endDate, line.bufferDays).blockedUntil;
    if (this.completedOn && this.completedOn < until) until = this.completedOn;
    line.blockedFrom = from;
    line.blockedUntil = until < from ? from : until;
  }
  this.rentalTotal = this.lines.reduce((n, l) => n + (l.lineTotal ?? 0), 0);
  this.depositTotal = this.lines.reduce((n, l) => n + (l.depositAmount ?? 0), 0);
});

bookingSchema.index({ bookingNumber: 1 }, { unique: true });
bookingSchema.index({ 'lines.productId': 1, status: 1, 'lines.blockedFrom': 1, 'lines.blockedUntil': 1 });
bookingSchema.index({ status: 1, 'lines.startDate': 1 });
bookingSchema.index({ status: 1, 'lines.endDate': 1 });
// Due back and overdue lists, cleaning ends (B0).
bookingSchema.index({ status: 1, 'lines.blockedUntil': 1 });
// The bookings list's default order (newest first, then _id); also serves createdAt ranges (B0, docs/performance).
bookingSchema.index({ createdAt: -1, _id: -1 });
bookingSchema.index({ customerId: 1, createdAt: -1 });
bookingSchema.index({ orderId: 1 });

export type BookingDoc = InferSchemaType<typeof bookingSchema>;
export const Booking = defineModel('Booking', bookingSchema);
