import 'server-only';
import { Schema, type InferSchemaType } from 'mongoose';
import { ID_PROOF_KINDS } from '@/lib/customer-constants';
import { CONSENT_SOURCES, OPT_OUT_REASONS } from '@/lib/notifications/constants';
import { day, defineModel, ref } from './_shared';

/*
 * data-model.md §1 customers, encrypted in B4 (D-291). Phone, email, address and each ID proof's
 * storage key are AES-256-GCM ciphertext (`*Enc`, src/server/customer-pii.ts) bound to the
 * customer and field, so a value copied to another record or field fails to decrypt. Exact
 * lookups go through blind indexes (keyed HMAC): `phoneIndex` of the last 10 digits (D-125) and
 * `emailIndex` of the lower-cased email. The name, measurements and notes stay plaintext (the B4
 * prompt: name search and sorting; not identifying on their own). The model never sees a
 * plaintext contact value; src/server/customers.ts seals them before writing.
 */
const idProofSchema = new Schema({
  kind: { type: String, enum: ID_PROOF_KINDS, required: true },
  fileName: { type: String, required: true, maxlength: 200 },
  contentType: { type: String, required: true },
  size: { type: Number, required: true },
  /** Private storage (Cloudinary `authenticated`); never leaves the server, not even decrypted (D-153, D-237, D-378). */
  storageKeyEnc: { type: String, required: true },
  uploadedBy: { ...ref('User'), required: true },
  uploadedAt: { type: Date, required: true },
});

/**
 * WhatsApp consent (docs/whatsapp/plan.md §7; WhatsApp policy: message only people who opted in).
 * When, how and by whom it was given, and when and why it ended. A STOP reply ends it at once.
 * `phoneEnc`/`phoneIndex` only when the customer chose a WhatsApp number other than their phone.
 */
const whatsappConsentSchema = new Schema(
  {
    optIn: { type: Boolean, default: false },
    optInAt: Date,
    optInSource: { type: String, enum: CONSENT_SOURCES },
    optInBy: ref('User'),
    optOutAt: Date,
    optOutReason: { type: String, enum: OPT_OUT_REASONS },
    /** unreachable: Meta said the number isn't on WhatsApp (131026); staff must confirm the number. */
    status: { type: String, enum: ['ok', 'unreachable'], default: 'ok' },
    language: String,
    phoneEnc: String,
    phoneIndex: String,
  },
  { _id: false }
);

/* Booking history is never embedded (unbounded): query bookings by customerId. */
const customerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    phoneEnc: String,
    /** Unique: one number, one customer (D-125), enforced by the index so racing creates can't both win. */
    phoneIndex: String,
    /** Only for duplicates that existed before B4 (seed, imports): searchable, merged away from the profile. */
    legacyPhoneIndex: String,
    emailEnc: String,
    emailIndex: String,
    addressEnc: String,
    notes: { type: String, maxlength: 1000 },
    measurements: { type: Schema.Types.Mixed },
    measuredOn: day,
    measurementHistory: {
      type: [new Schema({ measuredOn: day, values: Schema.Types.Mixed, recordedBy: ref('User'), recordedAt: Date }, { _id: false })],
      default: [],
    },
    idProofs: { type: [idProofSchema], default: [] },
    /** Erasure (DELETE /api/customers/[id]): personal fields gone, orders and payments kept until `retainUntil`. */
    anonymisedAt: Date,
    retainUntil: Date,
    /** Merged into another record (POST /api/customers/[id]/merge); its orders and bookings moved there. */
    mergedInto: ref('Customer'),
    notifications: { whatsapp: { type: whatsappConsentSchema, default: undefined } },
  },
  { timestamps: true }
);

/** Names sort and match regardless of case (the list sorts by name, D-155). */
export const NAME_COLLATION = { locale: 'en', strength: 2 } as const;

customerSchema.index({ phoneIndex: 1 }, { unique: true, partialFilterExpression: { phoneIndex: { $type: 'string' } } });
customerSchema.index({ legacyPhoneIndex: 1 }, { sparse: true });
customerSchema.index({ emailIndex: 1 }, { sparse: true });
/** Inbound WhatsApp replies are matched to the customer by the number they wrote from. */
customerSchema.index({ 'notifications.whatsapp.phoneIndex': 1 }, { sparse: true });
customerSchema.index({ name: 1 }, { collation: NAME_COLLATION });
customerSchema.index({ createdAt: -1 });

export type CustomerDoc = InferSchemaType<typeof customerSchema>;
export const Customer = defineModel('Customer', customerSchema);
