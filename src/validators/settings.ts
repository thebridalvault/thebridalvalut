import { z } from 'zod';
import { NOTIFICATION_TYPES, WHATSAPP_LANGUAGES } from '@/lib/notifications/constants';
import { BasisPoints, Money } from './common';

/*
 * StoreSettings (schema-gaps.md §4, D-83). One document; each Settings tab edits one
 * section and PATCHes it with the document `version` (STALE_VERSION on mismatch).
 * Percentages are integer basis points (1800 = 18%), money is integer minor units.
 */

const text = (max: number, msg: string) => z.string().trim().min(1, msg).max(max, `Use ${max} characters or fewer.`);
const optionalText = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer.`).optional().or(z.literal(''));

export const storeProfileSchema = z.object({
  storeName: text(80, 'Enter the store name.'),
  address: text(300, 'Enter the store address. It prints on invoices.'),
  phone: text(30, 'Enter a phone number customers can call.'),
  email: z.string().trim().toLowerCase().pipe(z.email('Enter an email like hello@example.com.')),
  /** Printed on invoices when set (e.g. GSTIN). */
  taxId: optionalText(30),
  /** IANA zone. Defines "today" for pickups, returns and reports (D-27). */
  timezone: z.string().min(1, 'Choose a timezone.'),
  /** BCP 47 tag for number and date formatting (OQ-40). */
  locale: z.string().min(2, 'Choose a format.'),
});

export const DEPOSIT_RULE_TYPES = ['flat', 'percent', 'per_product'] as const;
export const LATE_FEE_TYPES = ['per_day_flat', 'per_day_percent'] as const;

export const rentalRulesSchema = z
  .object({
    defaultBufferDays: z.number().int('Use whole days.').min(0, 'Can’t be negative.').max(30, 'Use 30 days or fewer.'),
    /** flat: minor units · percent: basis points of the rental price · per_product: product's own deposit only. */
    depositRule: z.object({ type: z.enum(DEPOSIT_RULE_TYPES), value: z.number().int().min(0) }),
    /** per_day_flat: minor units per day · per_day_percent: basis points of the rental price per day. */
    lateFee: z.object({
      type: z.enum(LATE_FEE_TYPES),
      value: z.number().int().min(0),
      graceDays: z.number().int('Use whole days.').min(0, 'Can’t be negative.').max(14, 'Use 14 days or fewer.'),
    }),
    requireFullPaymentAtPickup: z.boolean(),
    /**
     * OQ-14: minimum advance on a rental at booking, basis points of the rental total.
     * 0 (the default) lets staff reserve without payment (D-123).
     */
    minAdvanceBp: z.number().int().min(0).max(10_000, 'Use 100% or less.').optional(),
    /** OQ-20: days before the start date a pickup may happen. Default 0; not yet in the Settings UI. */
    earlyPickupDays: z.number().int().min(0).max(14).optional(),
  })
  .refine((r) => r.depositRule.type !== 'percent' || r.depositRule.value <= 10_000, { message: 'Use 100% or less.', path: ['depositRule', 'value'] })
  .refine((r) => r.lateFee.type !== 'per_day_percent' || r.lateFee.value <= 10_000, { message: 'Use 100% or less.', path: ['lateFee', 'value'] });

export const TAX_MODES = ['inclusive', 'exclusive', 'none'] as const;

export const taxRateSchema = z.object({
  id: z.string().min(1),
  label: text(30, 'Name this rate, e.g. “GST 18%”.'),
  percentBp: BasisPoints,
});

export const taxCurrencySchema = z
  .object({
    /** ISO 4217. Locked once an order exists (D-83). */
    currency: z.string().regex(/^[A-Z]{3}$/, 'Choose a currency.'),
    currencyMinorDigits: z.number().int().min(0).max(3),
    tax: z.object({
      mode: z.enum(TAX_MODES),
      rates: z.array(taxRateSchema).max(10, 'Use 10 rates or fewer.'),
      defaultRateId: z.string(),
    }),
    paymentMethods: z
      .array(text(30, 'Name this payment method.'))
      .min(1, 'Keep at least one payment method.')
      .max(12, 'Use 12 methods or fewer.')
      .refine((m) => new Set(m.map((x) => x.toLowerCase())).size === m.length, 'Each payment method needs a different name.'),
  })
  .refine((v) => v.tax.mode === 'none' || v.tax.rates.length > 0, { message: 'Add at least one tax rate, or choose “No tax”.', path: ['tax', 'rates'] })
  .refine((v) => v.tax.mode === 'none' || v.tax.rates.some((r) => r.id === v.tax.defaultRateId), { message: 'Choose a default rate.', path: ['tax', 'defaultRateId'] });

const numberPrefix = (example: string) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,8}$/, `Use 2 to 8 letters or digits, e.g. ${example}.`);

export const invoiceSettingsSchema = z
  .object({
    invoice: z.object({
      /** Sale invoices (D-18). */
      prefix: numberPrefix('TBV'),
      /** Next number for the current year. Can only move forward (D-83). */
      nextNumber: z.number().int('Use a whole number.').min(1, 'Use 1 or more.').max(999_999, 'Use 999999 or less.'),
      resetsYearly: z.boolean(),
      /** D-193: bookings (BK-…) and rental receipts (RCP-…) have their own counters. */
      bookingPrefix: numberPrefix('BK'),
      receiptPrefix: numberPrefix('RCP'),
    }),
  terms: z.object({
    /** Bumped by the server whenever `text` changes. */
    version: z.number().int(),
    text: text(10_000, 'Enter the rental terms customers accept at checkout.'),
    /** D-201: printed on every invoice and receipt (sales and rentals). Not versioned; empty prints nothing. */
    refundPolicy: optionalText(2_000),
  }),
  })
  .refine((v) => new Set([v.invoice.prefix, v.invoice.bookingPrefix, v.invoice.receiptPrefix]).size === 3, { message: 'Use a different prefix for invoices, bookings and receipts.', path: ['invoice', 'receiptPrefix'] });

export const emailSettingsSchema = z.object({
  /** Sender for emails (OQ-35): staff emails, and customer emails only as the WhatsApp fallback. */
  emailSender: z.object({
    fromName: text(60, 'Enter the sender name customers see.'),
    fromAddress: z.string().trim().toLowerCase().pipe(z.email('Enter an email like hello@example.com.')),
  }),
});

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time like 10:00.');
const reminder = z.object({
  /** Days before the pickup or return day (0 = the morning of the day). */
  daysBefore: z.number().int('Use whole days.').min(0, 'Can’t be negative.').max(7, 'Use 7 days or fewer.'),
  /** Store-local time it goes out. */
  at: clock,
});
/** Meta template names: lowercase letters, digits and underscores. */
const templateName = z.string().trim().regex(/^[a-z0-9_]{1,512}$/, 'Use lowercase letters, digits and underscores, as in Meta’s template list.');

/**
 * Customer WhatsApp messages (docs/whatsapp/plan.md §9). Off until the owner turns it on after
 * Meta approves the templates. Reminder times, quiet hours and the overdue cadence are store-local
 * and decide how many paid messages go out (§11).
 */
export const whatsappSettingsBase = z.object({
  enabled: z.boolean(),
  /** ISO 3166 country for numbers typed without a country code (IN: 98201 23456 → +91 98201 23456). */
  defaultCountry: z.string().regex(/^[A-Z]{2}$/, 'Choose a country.'),
  /** Languages with approved templates; customers get `defaultLanguage` unless their own is one of these. */
  languages: z.array(z.enum(WHATSAPP_LANGUAGES)).min(1, 'Choose at least one language.').max(WHATSAPP_LANGUAGES.length),
  defaultLanguage: z.enum(WHATSAPP_LANGUAGES),
  pickupReminder: reminder,
  returnReminder: reminder,
  overdue: z.object({
    /** One a day for this many days after the due day… */
    dailyFor: z.number().int('Use whole days.').min(0).max(30, 'Use 30 days or fewer.'),
    /** …then one every this many days… */
    thenEvery: z.number().int('Use whole days.').min(1, 'Use 1 day or more.').max(30, 'Use 30 days or fewer.'),
    /** …and never more than this many in all (0 sends none). */
    max: z.number().int('Use a whole number.').min(0).max(30, 'Use 30 or fewer.'),
  }),
  /** Nothing goes out from `start` until `end` (store time; may wrap midnight). Equal times mean no quiet hours. */
  quietHours: z.object({ start: clock, end: clock }),
  /** The number customers are told to call; empty uses the store phone. */
  supportPhone: z.string().trim().max(30, 'Use 30 characters or fewer.').optional().or(z.literal('')),
  /** Meta template name per message type, when a template was submitted under another name. */
  templateNames: z.partialRecord(z.enum(NOTIFICATION_TYPES), templateName).optional(),
  /** A customer message that is exactly one of these (any case) opts them out. */
  optOutWords: z
    .array(z.string().trim().min(1).max(30))
    .min(1, 'Keep at least one opt-out word.')
    .max(20),
  /** Send the matching email when WhatsApp can't be used (no consent, no number, failed). Off by default. */
  emailFallback: z.boolean(),
});
/** The default language must be one of the chosen ones. */
export const defaultLanguageChosen = (v: { languages: string[]; defaultLanguage: string }) => v.languages.includes(v.defaultLanguage);
export const whatsappSettingsSchema = whatsappSettingsBase.refine(defaultLanguageChosen, { message: 'The default language must be one of the chosen languages.', path: ['defaultLanguage'] });

/** PIN staff type to leave kiosk mode (D-170). */
export const KIOSK_PIN_PATTERN = /^\d{4,8}$/;
export const KIOSK_IDLE_SECONDS = { min: 30, max: 600, default: 60 } as const;

/**
 * Kiosk section (D-169, D-170). `exitPin` is write-only: the server stores a hash and the
 * document only says whether one is set. An empty or missing `exitPin` keeps the current PIN.
 */
export const kioskSettingsSchema = z.object({
  showPrices: z.boolean(),
  idleSeconds: z
    .number('Enter a number of seconds.')
    .int('Use whole seconds.')
    .min(KIOSK_IDLE_SECONDS.min, `Use ${KIOSK_IDLE_SECONDS.min} seconds or more.`)
    .max(KIOSK_IDLE_SECONDS.max, `Use ${KIOSK_IDLE_SECONDS.max} seconds or fewer.`),
  exitPin: z.string().regex(KIOSK_PIN_PATTERN, 'Use 4 to 8 digits.').optional().or(z.literal('')),
});

/**
 * B4 erasure (D-295): an erased customer's orders, bookings and payments stay this many years
 * after the erasure for the books (India keeps books of account 8 years), then a purge job may go.
 */
export const privacySettingsSchema = z.object({
  financialRetentionYears: z.number().int('Use whole years.').min(1, 'Use 1 year or more.').max(30, 'Use 30 years or fewer.'),
});

/** The full document (GET /api/settings, Admin view). */
export const storeSettingsSchema = storeProfileSchema
  .extend({
    version: z.number().int(),
    currency: z.string(),
    currencyMinorDigits: z.number().int(),
    tax: taxCurrencySchema.shape.tax,
    paymentMethods: z.array(z.string()),
    rental: rentalRulesSchema,
    invoice: invoiceSettingsSchema.shape.invoice,
    terms: invoiceSettingsSchema.shape.terms,
    emailSender: emailSettingsSchema.shape.emailSender,
    whatsapp: whatsappSettingsSchema,
    wishlistTtlHours: z.number().int(),
    inviteExpiryHours: z.number().int(),
    staffMaxDiscountPercent: z.number().int(),
    kiosk: kioskSettingsSchema.omit({ exitPin: true }).extend({ /** Read-only. */ exitPinSet: z.boolean() }),
    /** B4: how long an erased customer's financial records are kept. Optional for older documents. */
    privacy: privacySettingsSchema.optional(),
    /** Read-only: true once any order exists. */
    currencyLocked: z.boolean(),
    /** Read-only: the lowest number `invoice.nextNumber` may be set to. */
    invoiceMinNextNumber: z.number().int(),
  });

/** PATCH /api/settings: any subset of top-level fields plus the version being edited. */
export const storeSettingsUpdateSchema = storeSettingsSchema
  .omit({ version: true, currencyLocked: true, invoiceMinNextNumber: true })
  .partial()
  .extend({
    version: z.number().int(),
    kiosk: kioskSettingsSchema.optional(),
    // The document shape allows any integer; a write is bounded (B2).
    wishlistTtlHours: z.number().int('Use whole hours.').min(1, 'Use 1 hour or more.').max(168, 'Use 168 hours (7 days) or fewer.').optional(),
    inviteExpiryHours: z.number().int('Use whole hours.').min(1, 'Use 1 hour or more.').max(168, 'Use 168 hours (7 days) or fewer.').optional(),
    staffMaxDiscountPercent: z.number().int('Use a whole percent.').min(0, 'Can’t be negative.').max(100, 'Use 100% or less.').optional(),
  });

export type StoreSettings = z.infer<typeof storeSettingsSchema>;
export type StoreSettingsUpdateInput = z.infer<typeof storeSettingsUpdateSchema>;
export type StoreProfileInput = z.infer<typeof storeProfileSchema>;
export type RentalRulesInput = z.infer<typeof rentalRulesSchema>;
export type TaxCurrencyInput = z.infer<typeof taxCurrencySchema>;
export type InvoiceSettingsInput = z.infer<typeof invoiceSettingsSchema>;
export type KioskSettingsInput = z.infer<typeof kioskSettingsSchema>;
export type EmailSettingsInput = z.infer<typeof emailSettingsSchema>;
export type WhatsAppSettings = z.infer<typeof whatsappSettingsSchema>;
export type TaxRate = z.infer<typeof taxRateSchema>;
