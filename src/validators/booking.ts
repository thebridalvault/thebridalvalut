import { z } from 'zod';
import { CANCEL_REASONS, RETURN_CONDITIONS } from '@/lib/booking-constants';
import { WISHLIST_CODE_PATTERN } from '@/lib/kiosk-constants';
import { DateOnly, Money, ObjectId, Page } from './common';
import { whatsappConsentSchema } from './customer';

/*
 * Checkout and availability (api-contract.md §3.4, §3.6, §4). The Phase 1 booking validator
 * is still absent, so this follows the contract's CartLine / PaymentInput / CheckoutInput
 * sketch (D-120). `bookingCreateSchema` is the body of POST /api/orders: one checkout makes
 * one Order with its sale lines and the bookings for its rental lines (D-06).
 * Money is integer minor units, dates are store-local whole days (YYYY-MM-DD).
 */

export const LINE_TYPES = ['sale', 'rental'] as const;
export type LineType = (typeof LINE_TYPES)[number];

const qty = z.number().int('Use a whole number.').min(1, 'Use 1 or more.').max(999, 'Use 999 or fewer.');

/*
 * Lines are strict (B0): only productId, type, qty, dates (rentals) and the line's discount share.
 * A price, a total or dates on a sale line are rejected, not ignored: the server prices every line
 * from the product and the settings (CLAUDE.md "never trust the client").
 */
const saleLine = z.strictObject({
  type: z.literal('sale'),
  productId: ObjectId,
  qty,
  /** This line's share of the cart discount (D-124). */
  discount: Money.default(0),
});

const rentalLine = z
  .strictObject({
    type: z.literal('rental'),
    productId: ObjectId,
    qty,
    startDate: DateOnly,
    endDate: DateOnly,
    discount: Money.default(0),
  })
  .refine((l) => l.startDate <= l.endDate, { message: 'The return day must be on or after the pickup day.', path: ['endDate'] });

export const cartLineSchema = z.discriminatedUnion('type', [saleLine, rentalLine]);

/** What a payment pays for. Refunds and fees on returns are separate endpoints. */
export const CHECKOUT_PAYMENT_KINDS = ['sale', 'rental', 'deposit'] as const;
export const PAYMENT_KINDS = ['sale', 'rental', 'deposit', 'late_fee', 'damage_charge', 'extension_fee'] as const;

export const paymentInputSchema = z.object({
  kind: z.enum(PAYMENT_KINDS),
  /** One of StoreSettings.paymentMethods (PAYMENT_METHOD_INVALID otherwise). */
  method: z.string().trim().min(1, 'Choose how the customer pays.'),
  amount: Money.positive('Enter an amount above zero.'),
  reference: z.string().trim().max(80).optional(),
});

export const WISHLIST_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Six characters from the unambiguous alphabet (schema-gaps §4, no 0/O, 1/I/L). */
export { WISHLIST_CODE_PATTERN };

export const bookingCreateSchema = z
  .object({
    /** Required when any line is a rental. */
    customerId: ObjectId.optional(),
    lines: z.array(cartLineSchema).min(1, 'Add at least one item.').max(50, 'Use 50 lines or fewer.'),
    payments: z.array(paymentInputSchema).max(10).default([]),
    wishlistCode: z.string().regex(WISHLIST_CODE_PATTERN).optional(),
    /** Required true when any line is a rental. */
    termsAccepted: z.boolean(),
    /** The terms version the customer saw (orders snapshot it, E25). */
    termsVersion: z.number().int().optional(),
    /** Admin only, required if any start is before today (E9). */
    backdateReason: z.string().trim().max(300).optional(),
    /** Why a discount was given (audited with the order, D-124). */
    discountReason: z.string().trim().max(200).optional(),
    note: z.string().trim().max(500).optional(),
    /** Who closed the sale, for staff sales (D-207). Optional; an active team member. */
    salesStaffId: ObjectId.optional(),
    /** "Send bill and reminders on WhatsApp" at the till: recorded as POS consent with the order (docs/whatsapp). */
    whatsapp: whatsappConsentSchema.optional(),
  })
  .superRefine((input, ctx) => {
    const hasRental = input.lines.some((l) => l.type === 'rental');
    if (hasRental && !input.customerId) ctx.addIssue({ code: 'custom', path: ['customerId'], message: 'Rentals need a customer. Add or choose one.' });
    if (input.whatsapp && !input.customerId) ctx.addIssue({ code: 'custom', path: ['whatsapp'], message: 'Choose a customer to send the bill on WhatsApp.' });
    if (hasRental && !input.termsAccepted) ctx.addIssue({ code: 'custom', path: ['termsAccepted'], message: 'The customer must accept the rental terms.' });
    const kinds = new Set(input.payments.map((p) => p.kind));
    if (!hasRental && (kinds.has('rental') || kinds.has('deposit'))) ctx.addIssue({ code: 'custom', path: ['payments'], message: 'Rental and deposit payments need a rental line.' });
    for (const k of kinds) {
      if (!(CHECKOUT_PAYMENT_KINDS as readonly string[]).includes(k)) ctx.addIssue({ code: 'custom', path: ['payments'], message: 'Checkout takes sale, rental and deposit payments only.' });
    }
  });

/** Alias with the contract's name. */
export const checkoutSchema = bookingCreateSchema;

/**
 * POST /api/availability/check (advisory, no lock). The contract's lines are rental lines;
 * sale lines (no dates) are accepted too, so one call covers a mixed cart (D-121).
 * Lines are checked in order: earlier lines in the same cart count as taken for later ones.
 */
export const availabilityCheckSchema = z.object({
  excludeBookingId: ObjectId.optional(),
  lines: z
    .array(
      z.union([
        z.strictObject({ type: z.literal('sale'), productId: ObjectId, qty }),
        z
          .strictObject({ type: z.literal('rental').default('rental'), productId: ObjectId, qty, startDate: DateOnly, endDate: DateOnly })
          .refine((l) => l.startDate <= l.endDate, { message: 'The return day must be on or after the pickup day.', path: ['endDate'] }),
      ])
    )
    .min(1)
    .max(50),
});

/**
 * POST /api/orders/quote (B5): the cart priced and checked on the server, nothing written. The
 * checkout body without payments, terms or notes (a quote can be asked for before any of those).
 */
export const orderQuoteSchema = z.object({
  customerId: ObjectId.optional(),
  lines: z.array(cartLineSchema).min(1, 'Add at least one item.').max(50, 'Use 50 lines or fewer.'),
  backdateReason: z.string().trim().max(300).optional(),
});

export type CartLineInput = z.infer<typeof cartLineSchema>;
export type PaymentInput = z.infer<typeof paymentInputSchema>;
export type BookingCreateInput = z.input<typeof bookingCreateSchema>;
export type BookingCreateData = z.infer<typeof bookingCreateSchema>;
export type AvailabilityCheckInput = z.input<typeof availabilityCheckSchema>;

/* ---------- after the sale: booking actions (api-contract §3.7, Phase 7) ---------- */

const reason = (msg: string) => z.string().trim().min(3, msg).max(300, 'Use 300 characters or fewer.');
/**
 * A condition photo: the private key from the upload's complete step (`booking-photos/<hex>.webp`,
 * api-contract §5 #5). The server only accepts its own keys.
 */
const photoUrl = z.string().min(1).max(2000);

/** PATCH /api/bookings/[id]: staff notes (D-148). Dates are changed through extend. */
export const bookingNotesSchema = z.object({
  notes: z.string().trim().max(1000, 'Use 1,000 characters or fewer.'),
});

/** POST /api/bookings/[id]/pickup (T4). The photo ID check is required (D-145). */
export const pickupSchema = z
  .object({
    payments: z.array(paymentInputSchema).max(8).default([]),
    checklist: z.object({ idChecked: z.boolean(), idNote: z.string().trim().max(120).optional() }),
    /** Admin only: hand over with a balance still due. */
    overrideBalance: z.boolean().default(false),
    overrideReason: z.string().trim().max(300).optional(),
    photos: z.array(photoUrl).max(8).default([]),
    note: z.string().trim().max(500).optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.checklist.idChecked) ctx.addIssue({ code: 'custom', path: ['checklist', 'idChecked'], message: 'Check the customer’s photo ID before handing anything over.' });
    if (v.overrideBalance && (v.overrideReason ?? '').length < 3) ctx.addIssue({ code: 'custom', path: ['overrideReason'], message: 'Say why the balance can wait.' });
    for (const p of v.payments) {
      if (p.kind !== 'rental' && p.kind !== 'deposit') ctx.addIssue({ code: 'custom', path: ['payments'], message: 'Pickup takes rental and deposit payments only.' });
    }
  });

export const returnLineSchema = z
  .object({
    lineIndex: z.number().int().min(0),
    condition: z.enum(RETURN_CONDITIONS),
    damageNotes: z.string().trim().max(500).optional(),
    damageCharge: Money.default(0),
    photos: z.array(photoUrl).max(8).default([]),
  })
  .refine((l) => l.condition === 'good' || (l.damageNotes ?? '').length >= 3, { message: 'Describe what’s wrong.', path: ['damageNotes'] });

/** POST /api/bookings/[id]/return (T6, T6a). Lines not listed stay out (partial return). */
export const returnSchema = z
  .object({
    dryRun: z.boolean().default(false),
    /** Store-local today unless an admin records an earlier day (with a reason). */
    returnDate: DateOnly,
    backdateReason: z.string().trim().max(300).optional(),
    lines: z.array(returnLineSchema).min(1, 'Choose at least one item that came back.'),
    /** Admin only: replaces the computed late fee for each returned line (0 = waived, D-147). */
    lateFeeOverride: z.object({ amount: Money, reason: reason('Say why the late fee changed.') }).optional(),
    depositRefund: z.object({ amount: Money, method: z.string().trim().min(1, 'Choose how the deposit goes back.') }).optional(),
    /** Required when the refund differs from the suggestion (held − fees − charges). */
    adjustReason: z.string().trim().max(300).optional(),
    payments: z.array(paymentInputSchema).max(8).default([]),
    note: z.string().trim().max(500).optional(),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<number>();
    for (const l of v.lines) {
      if (seen.has(l.lineIndex)) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Each item can be returned once.' });
      seen.add(l.lineIndex);
    }
    for (const p of v.payments) {
      if (p.kind !== 'late_fee' && p.kind !== 'damage_charge' && p.kind !== 'rental') ctx.addIssue({ code: 'custom', path: ['payments'], message: 'A return takes fee and balance payments only.' });
    }
  });

/** POST /api/bookings/[id]/extend (T3). `dryRun` returns the fee or the conflict without saving. */
export const extendSchema = z.object({
  dryRun: z.boolean().default(false),
  newEndDate: DateOnly,
  payments: z.array(paymentInputSchema).max(4).default([]),
  note: z.string().trim().max(300).optional(),
});

/** POST /api/bookings/[id]/cancel (T5). Refund amounts are the staff's choice, capped (OQ-17). */
export const cancelSchema = z
  .object({
    reason: z.enum(CANCEL_REASONS),
    note: z.string().trim().max(300).optional(),
    refunds: z.array(z.object({ kind: z.enum(['refund', 'deposit_refund']), amount: Money.positive('Enter an amount above zero.'), method: z.string().trim().min(1, 'Choose how the money goes back.') })).max(4).default([]),
  })
  .refine((v) => v.reason !== 'other' || (v.note ?? '').length >= 3, { message: 'Say why the booking is cancelled.', path: ['note'] });

/** POST /api/bookings/[id]/complete (T7). A reason is required when cleaning ends early (D-149). */
export const completeSchema = z.object({ note: z.string().trim().max(300).optional() });

/** POST /api/orders/[id]/payments: a payment against the order, tied to a booking when it's for one. */
export const orderPaymentSchema = paymentInputSchema.extend({ bookingId: ObjectId.optional() });

/** POST /api/orders/[id]/refunds (Admin). `kind` and `bookingId` are additive (D-150). */
export const refundSchema = z.object({
  kind: z.enum(['refund', 'deposit_refund']).default('refund'),
  bookingId: ObjectId.optional(),
  amount: Money.positive('Enter an amount above zero.'),
  method: z.string().trim().min(1, 'Choose how the money goes back.'),
  reason: reason('Say why this is refunded.'),
});

/** POST /api/orders/[id]/void (E26, no UI): the number stays, reserved bookings are cancelled. */
export const voidSchema = z.object({ reason: reason('Say why this bill is void.') });

/** PATCH /api/bookings/[id]/dates (T2, no UI): new dates per line of a reserved booking. */
export const bookingDatesSchema = z.object({
  lines: z
    .array(z.object({ lineIndex: z.number().int().min(0), startDate: DateOnly, endDate: DateOnly }).refine((l) => l.startDate <= l.endDate, { message: 'The return day must be on or after the pickup day.', path: ['endDate'] }))
    .min(1)
    .max(50)
    .refine((ls) => new Set(ls.map((l) => l.lineIndex)).size === ls.length, { message: 'Each item can be listed once.' }),
  reason: reason('Say why the dates change.'),
});

const listText = z.string().trim().max(80).optional();

/** GET /api/orders (P-05, admin search). Days are store-local and inclusive. */
export const orderListQuerySchema = Page.extend({
  from: DateOnly.optional(),
  to: DateOnly.optional(),
  createdBy: ObjectId.optional(),
  status: z.enum(['open', 'paid', 'partially_paid', 'void']).optional(),
  kind: z.enum(['sale', 'rental']).optional(),
  q: listText,
});

/** The booking list filters without status, period and page: GET /api/bookings/counts (D-157). */
export const bookingCountsQuerySchema = z.object({
  due: z.enum(['pickup_today', 'return_today', 'overdue']).optional(),
  /** Bookings whose dates overlap [from, to]. */
  from: DateOnly.optional(),
  to: DateOnly.optional(),
  productId: ObjectId.optional(),
  customerId: ObjectId.optional(),
  /** B5 prompt: the bookings of one order. */
  orderId: ObjectId.optional(),
  q: listText,
});

/** GET /api/bookings (AD-11, P-06, P-12, the calendar, product history). */
export const bookingListQuerySchema = Page.extend({
  ...bookingCountsQuerySchema.shape,
  status: z.enum(['reserved', 'picked_up', 'returned', 'completed', 'cancelled']).optional(),
  period: z.enum(['current', 'past']).optional(),
});

export type OrderQuoteInput = z.input<typeof orderQuoteSchema>;
export type VoidInput = z.input<typeof voidSchema>;
export type BookingDatesInput = z.input<typeof bookingDatesSchema>;
export type OrderListParams = z.infer<typeof orderListQuerySchema>;
export type BookingListParams = z.infer<typeof bookingListQuerySchema>;
export type BookingCountsParams = z.infer<typeof bookingCountsQuerySchema>;
export type BookingNotesInput = z.input<typeof bookingNotesSchema>;
export type PickupInput = z.input<typeof pickupSchema>;
export type ReturnInput = z.input<typeof returnSchema>;
export type ReturnLineInput = z.input<typeof returnLineSchema>;
export type ExtendInput = z.input<typeof extendSchema>;
export type CancelInput = z.input<typeof cancelSchema>;
export type CompleteInput = z.input<typeof completeSchema>;
export type OrderPaymentInput = z.input<typeof orderPaymentSchema>;
export type RefundInput = z.input<typeof refundSchema>;
