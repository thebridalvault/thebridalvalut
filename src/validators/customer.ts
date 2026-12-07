import { z } from 'zod';
import { ID_PROOF_KINDS, ID_PROOF_MAX_BYTES, ID_PROOF_TYPES, isContactQuery } from '@/lib/customer-constants';
import { DateOnly, ObjectId, Page } from './common';
import { UploadId } from './upload';

/*
 * Customers (api-contract.md §3.5). The Phase 1 validator is still absent, so this follows
 * OQ-34's default (name, phone, email, notes) plus the optional measurements the POS
 * quick-add asks for (D-125). Phone is required on the POS so staff can find people again.
 */

/**
 * Digits with an optional leading +, spaces, dashes or brackets; 7 to 15 digits. Normalised to
 * single spaces (the stored display form); the server matches people on phoneKey (last 10 digits).
 */
const phone = z
  .string()
  .trim()
  .refine((v) => /^\+?[\d\s()-]+$/.test(v) && v.replace(/\D/g, '').length >= 7 && v.replace(/\D/g, '').length <= 15, 'Enter a phone number with 7 to 15 digits.')
  .transform((v) => v.replace(/\s+/g, ' '));

/** The same phone rule, for the kiosk wishlist's optional number (D-167). */
export const phoneSchema = phone;

/** Centimetres, to the half centimetre. */
const cm = (label: string) =>
  z
    .number(`Enter the ${label} in centimetres.`)
    .min(10, 'Use 10 cm or more.')
    .max(250, 'Use 250 cm or less.')
    .refine((n) => Number.isInteger(n * 2), 'Round to the nearest half centimetre.')
    .optional();

export { MEASUREMENT_FIELDS } from '@/lib/customer-constants';

export const measurementsSchema = z.object({
  bust: cm('bust'),
  waist: cm('waist'),
  hips: cm('hips'),
  height: cm('height'),
});

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(120)
  .pipe(z.union([z.literal(''), z.email('Enter an email like name@example.com, or leave it empty.')]));

export const customerCreateSchema = z.object({
  name: z.string().trim().min(1, 'Enter the customer’s name.').max(80, 'Use 80 characters or fewer.'),
  phone,
  email: email.optional().transform((v) => v || undefined),
  measurements: measurementsSchema.optional(),
  /** Optional postal address (B0); the screens don't ask for it yet. Empty = missing. */
  address: z.string().trim().max(300, 'Use 300 characters or fewer.').optional().transform((v) => v || undefined),
  notes: z.string().trim().max(500, 'Use 500 characters or fewer.').optional().transform((v) => v || undefined),
});

/**
 * PATCH /api/customers/[id] (Phase 7). Any subset; `email: ''` and `notes: ''` clear them.
 * New measurements are a new entry with the day they were taken; the previous one moves to
 * the history (D-152).
 */
export const customerUpdateSchema = z.object({
  name: customerCreateSchema.shape.name.optional(),
  phone: phone.optional(),
  email: email.optional(),
  address: z.string().trim().max(300, 'Use 300 characters or fewer.').optional(),
  notes: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
  measurements: measurementsSchema
    .extend({ measuredOn: DateOnly })
    .refine((m) => m.bust !== undefined || m.waist !== undefined || m.hips !== undefined || m.height !== undefined, { message: 'Enter at least one measurement.', path: ['bust'] })
    .optional(),
});

/**
 * WhatsApp consent (docs/whatsapp/plan.md §7): POST /api/customers/[id]/whatsapp and the `whatsapp`
 * part of a checkout. `phone` is a WhatsApp number other than the customer's phone; empty uses the
 * phone. The server turns it into E.164 with the store's default country and refuses an invalid one.
 */
export const whatsappConsentSchema = z.object({
  optIn: z.boolean(),
  phone: z.union([z.literal(''), phone]).optional(),
});
export type WhatsAppConsentInput = z.infer<typeof whatsappConsentSchema>;

/* ---------- B4 (api-contract §3 B4) ---------- */

export const CUSTOMER_LIST_FILTERS = ['upcoming', 'out', 'balance_due', 'deposit_held', 'no_bookings'] as const;

/**
 * GET /api/customers. `q` matches a name (contains, any case), a whole phone number (exact, on
 * the blind index: the last 10 digits) or a whole email (exact). Contact details are encrypted,
 * so partial phone or email search isn't possible (D-291).
 */
export const customerListQuerySchema = Page.extend({
  q: z.string().trim().max(120, 'Use 120 characters or fewer.').optional().transform((v) => v || undefined),
  filter: z.enum(CUSTOMER_LIST_FILTERS).or(z.literal('')).optional().transform((v) => v || undefined),
});

export { isContactQuery };

/** GET /api/customers: names only in the query string. */
export const customerListGetSchema = customerListQuerySchema.refine((v) => !v.q || !isContactQuery(v.q), {
  message: 'Search by phone number or email with POST /api/customers/search.',
  path: ['q'],
});

/** A file name for display only: no folders, no control characters. */
const fileName = z
  .string()
  .transform((v) => (v.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim())
  .pipe(z.string().min(1, 'Name the file.').max(200, 'Use a file name of 200 characters or fewer.'));

/** POST /api/customers/[id]/id-proofs/presign (the B4 prompt): the same policy as /api/uploads/presign for kind id_proof. */
export const idProofPresignSchema = z.object({
  contentType: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => (ID_PROOF_TYPES as readonly string[]).includes(v), 'Use a JPG, PNG or PDF file.'),
  size: z.number().int('Use whole bytes.').min(1, 'That file is empty.').max(ID_PROOF_MAX_BYTES, `Use a file of ${ID_PROOF_MAX_BYTES / (1024 * 1024)} MB or less.`),
});

/** POST /api/customers/[id]/id-proofs: completes a presigned upload (D-238). */
export const idProofCompleteSchema = z.object({
  uploadId: UploadId,
  kind: z.enum(ID_PROOF_KINDS),
  fileName: fileName.optional(),
});

/** POST /api/customers/[id]/merge: this customer is merged into `intoId`, which survives. */
export const customerMergeSchema = z.object({ intoId: ObjectId });

export type CustomerListQuery = z.input<typeof customerListQuerySchema>;
export type CustomerListParams = z.output<typeof customerListQuerySchema>;
export type IdProofCompleteInput = z.infer<typeof idProofCompleteSchema>;

export type Measurements = z.infer<typeof measurementsSchema>;
export type CustomerUpdateInput = z.input<typeof customerUpdateSchema>;
export type CustomerUpdateData = z.infer<typeof customerUpdateSchema>;
export type CustomerCreateInput = z.input<typeof customerCreateSchema>;
export type CustomerCreateData = z.infer<typeof customerCreateSchema>;
