import { z } from 'zod';
import { DateOnly } from './common';

/*
 * Customers (api-contract.md §3.5). The Phase 1 validator is still absent, so this follows
 * OQ-34's default (name, phone, email, notes) plus the optional measurements the POS
 * quick-add asks for (D-125). Phone is required on the POS so staff can find people again.
 */

/** Digits with an optional leading +, spaces, dashes or brackets; 7 to 15 digits. */
const phone = z
  .string()
  .trim()
  .refine((v) => /^\+?[\d\s()-]+$/.test(v) && v.replace(/\D/g, '').length >= 7 && v.replace(/\D/g, '').length <= 15, 'Enter a phone number with 7 to 15 digits.');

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
  notes: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
  measurements: measurementsSchema
    .extend({ measuredOn: DateOnly })
    .refine((m) => m.bust !== undefined || m.waist !== undefined || m.hips !== undefined || m.height !== undefined, { message: 'Enter at least one measurement.', path: ['bust'] })
    .optional(),
});

export type Measurements = z.infer<typeof measurementsSchema>;
export type CustomerUpdateInput = z.input<typeof customerUpdateSchema>;
export type CustomerCreateInput = z.input<typeof customerCreateSchema>;
export type CustomerCreateData = z.infer<typeof customerCreateSchema>;
