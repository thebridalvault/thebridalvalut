import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { ORDER_KINDS, ORDER_STATUSES } from '@/lib/constants';
import { TAX_MODES } from '@/validators/settings';
import { defineModel, moneyRequired, ref } from './_shared';

/*
 * A bill (D-06, D-191): a mixed cart makes a sale order and a rental order in one transaction.
 * Totals, the tax rate and the terms version are snapshots taken at commit (schema-gaps §11).
 * `idempotencyKey` is unique so a re-run of a stale checkout finds the first order (api-contract §1).
 * `status` is derived from the payments ledger and stored for the list filter; nothing sets it from input.
 */
const saleLineSchema = new Schema(
  {
    productId: { ...ref('Product'), required: true },
    nameSnapshot: { type: String, required: true },
    skuSnapshot: String,
    qty: { type: Number, required: true, min: 1 },
    unitPrice: moneyRequired,
    discount: moneyRequired,
    tax: moneyRequired,
  },
  { _id: false }
);

const orderSchema = new Schema(
  {
    kind: { type: String, enum: ORDER_KINDS, required: true },
    number: { type: String, required: true },
    customerId: ref('Customer'),
    saleLines: { type: [saleLineSchema], default: [] },
    bookingIds: { type: [ref('Booking')], default: [] },
    totals: {
      subtotal: moneyRequired,
      discount: moneyRequired,
      tax: moneyRequired,
      total: moneyRequired,
      depositDue: moneyRequired,
      taxMode: { type: String, enum: TAX_MODES, required: true },
      taxRate: { type: new Schema({ label: String, percentBp: Number }, { _id: false }), default: null },
    },
    discountReason: String,
    status: { type: String, enum: ORDER_STATUSES, required: true },
    termsVersion: Number,
    /** `${actorId}:${Idempotency-Key}`; a mixed cart suffixes `:sale` / `:rental`. */
    idempotencyKey: { type: String, required: true },
    createdBy: { ...ref('User'), required: true },
    salesStaffId: ref('User'),
    wishlistId: ref('Wishlist'),
    void: { type: new Schema({ at: Date, by: ref('User'), reason: String }, { _id: false }), default: undefined },
    /**
     * B5 money lock: every write to this order's bookings or ledger bumps it first inside its
     * transaction, so two payments, refunds or transitions on one order can't both pass a balance
     * check (the loser hits a write conflict, retries and re-checks).
     */
    ledgerRev: { type: Number, default: 0 },
    /** `${actorId}:${Idempotency-Key}` of the last actions applied, so a re-run after a crash finds them (D-298). */
    opKeys: { type: [String], default: [] },
  },
  { timestamps: true }
);
orderSchema.index({ number: 1 }, { unique: true });
orderSchema.index({ idempotencyKey: 1 }, { unique: true });
// The orders list's order (newest first, then _id); also serves createdAt ranges (docs/performance).
orderSchema.index({ createdAt: -1, _id: -1 });
orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index({ salesStaffId: 1, createdAt: -1 });
orderSchema.index({ createdBy: 1, createdAt: -1 });
orderSchema.index({ status: 1 });

export type OrderDoc = InferSchemaType<typeof orderSchema>;
export const Order = defineModel('Order', orderSchema);
