import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { DEPOSIT_RULE_TYPES, LATE_FEE_TYPES, TAX_MODES } from '@/validators/settings';
import { defineModel, ref } from './_shared';

/*
 * The single settings document (`_id: 'store'`), shaped like storeSettingsSchema. Derived
 * read-only values (currencyLocked, invoiceMinNextNumber, kiosk.exitPinSet) are computed on
 * read, never stored. The exit PIN is kept only as a bcrypt hash.
 */
const storeSettingsSchema = new Schema(
  {
    _id: { type: String, default: 'store' },
    version: { type: Number, default: 1 },
    storeName: { type: String, required: true },
    address: { type: String, default: '' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    taxId: String,
    timezone: { type: String, required: true },
    locale: { type: String, required: true },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    currencyMinorDigits: { type: Number, required: true, min: 0, max: 3 },
    tax: {
      mode: { type: String, enum: TAX_MODES, required: true },
      rates: { type: [new Schema({ id: String, label: String, percentBp: Number }, { _id: false })], default: [] },
      defaultRateId: { type: String, default: '' },
    },
    paymentMethods: { type: [String], default: [] },
    rental: {
      defaultBufferDays: { type: Number, required: true },
      depositRule: { type: { type: String, enum: DEPOSIT_RULE_TYPES, required: true }, value: { type: Number, required: true } },
      lateFee: { type: { type: String, enum: LATE_FEE_TYPES, required: true }, value: { type: Number, required: true }, graceDays: { type: Number, default: 0 } },
      requireFullPaymentAtPickup: { type: Boolean, default: false },
      minAdvanceBp: { type: Number, default: 0 },
      earlyPickupDays: { type: Number, default: 0 },
    },
    invoice: {
      prefix: { type: String, required: true },
      nextNumber: { type: Number, required: true, min: 1 },
      resetsYearly: { type: Boolean, default: true },
      bookingPrefix: { type: String, required: true },
      receiptPrefix: { type: String, required: true },
    },
    terms: { version: { type: Number, default: 1 }, text: { type: String, default: '' }, refundPolicy: String },
    emailSender: { fromName: String, fromAddress: String },
    /** Customer WhatsApp (docs/whatsapp/plan.md §9); validated by whatsappSettingsSchema, stored whole. */
    whatsapp: Schema.Types.Mixed,
    wishlistTtlHours: { type: Number, default: 2 },
    inviteExpiryHours: { type: Number, default: 72 },
    staffMaxDiscountPercent: { type: Number, default: 0 },
    kiosk: { showPrices: { type: Boolean, default: true }, idleSeconds: { type: Number, default: 60 }, exitPinHash: String },
    /** B4 (D-295): years an erased customer's financial records are kept. */
    privacy: { financialRetentionYears: { type: Number, min: 1, max: 30 } },
    /** Who saved last (PATCH /api/settings); the audit log has the full history. */
    updatedBy: ref('User'),
  },
  { timestamps: true }
);

export type StoreSettingsDoc = InferSchemaType<typeof storeSettingsSchema>;
export const StoreSettingsModel = defineModel('StoreSettings', storeSettingsSchema);
