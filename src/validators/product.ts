import { z } from 'zod';
import { DateOnly, Money, ObjectId, Page } from './common';

/*
 * Products (api-contract.md §3.4, §4). The Phase 1 file this was meant to extend is still
 * absent, so this follows the contract sketch plus the Phase 3 additions (D-99): `sku`,
 * `costPrice`, per-image alt text and bulk actions. Money is integer minor units; the form
 * converts major units as the person types (MoneyInput).
 */

export const PRODUCT_STATUSES = ['active', 'archived', 'out_of_service', 'lost'] as const;
export const TRACKING_MODES = ['unique', 'quantity'] as const;
export const RENTAL_PRICE_UNITS = ['per_rental', 'per_day'] as const;
/** api-contract §3.4: jpg/png/webp, 5 MB. */
export const PRODUCT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const PRODUCT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PRODUCT_IMAGE_MAX_COUNT = 12;
export const BUFFER_DAYS_MAX = 30;
/** Silhouette and style tags for the kiosk filter (D-164). */
export const PRODUCT_TAGS_MAX = 12;
export const PRODUCT_TAG_MAX_LENGTH = 30;

/** Letters, digits and dashes; stored upper-case so "leh-001" and "LEH-001" collide. */
export const SKU_PATTERN = /^[A-Z0-9][A-Z0-9-]{1,31}$/;
/** CODE128-safe characters every scanner sends the same way. */
export const BARCODE_PATTERN = /^[A-Z0-9.-]{4,48}$/;

const optionalText = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer.`).optional();

/** Where an uploaded photo lives: an http(s) or blob: URL, or a same-origin path like /uploads/x.jpg. */
const imageUrl = z.union([z.url({ protocol: /^(https?|blob)$/ }), z.string().regex(/^\/[^/]/)], { error: 'That image didn’t upload. Remove it and try again.' });

export const productImageSchema = z.object({
  url: imageUrl,
  alt: z.string().trim().min(1, 'Describe this photo for people who can’t see it.').max(200, 'Use 200 characters or fewer.'),
});

const productFields = z.object({
  name: z.string().trim().min(1, 'Enter the product name.').max(120, 'Use 120 characters or fewer.'),
  sku: z.string().trim().toUpperCase().regex(SKU_PATTERN, 'Use 2 to 32 letters, digits or dashes, e.g. LEH-RUBY-M.'),
  /** Category id (D-80). */
  category: ObjectId.or(z.literal('')).refine((v) => v !== '', 'Choose a category.'),
  description: optionalText(2000),
  barcode: z.string().trim().toUpperCase().regex(BARCODE_PATTERN, 'Use 4 to 48 letters, digits, dots or dashes.'),
  tracking: z.enum(TRACKING_MODES),
  stockQty: z.number('Enter how many you have.').int('Use a whole number.').min(1, 'Use 1 or more.').max(9999, 'Use 9999 or fewer.'),
  sellable: z.boolean(),
  rentable: z.boolean(),
  salePrice: Money.optional(),
  rentalPrice: Money.optional(),
  rentalPriceUnit: z.enum(RENTAL_PRICE_UNITS),
  /** Overrides the store deposit rule for this product. */
  depositAmount: Money.optional(),
  /** Admin only, never shown to Staff or the kiosk. */
  costPrice: Money.optional(),
  /** Overrides StoreSettings.rental.defaultBufferDays. Undefined = store default. */
  bufferDays: z.number().int('Use whole days.').min(0, 'Can’t be negative.').max(BUFFER_DAYS_MAX, `Use ${BUFFER_DAYS_MAX} days or fewer.`).optional(),
  size: optionalText(20),
  colour: optionalText(40),
  /** D-164: silhouette or style ("A-line", "Lightweight"). Optional; an empty list clears them. */
  tags: z
    .array(z.string().trim().min(1).max(PRODUCT_TAG_MAX_LENGTH, `Keep each tag to ${PRODUCT_TAG_MAX_LENGTH} characters or fewer.`))
    .max(PRODUCT_TAGS_MAX, `Use ${PRODUCT_TAGS_MAX} tags or fewer.`)
    .refine((t) => new Set(t.map((x) => x.toLowerCase())).size === t.length, 'Each tag only once.')
    .optional(),
  /** First image is the primary one (D-102). */
  images: z.array(productImageSchema).max(PRODUCT_IMAGE_MAX_COUNT, `Use ${PRODUCT_IMAGE_MAX_COUNT} photos or fewer.`),
  showOnKiosk: z.boolean(),
  /** D-171: shown on the kiosk's welcome slideshow (only while it's shown on the kiosk). */
  featured: z.boolean().optional(),
});

type ProductFields = z.infer<typeof productFields>;

type RuleInput = { [K in keyof ProductFields]?: ProductFields[K] | null };

/** Cross-field rules, shared by create and update (update only checks what it sends). */
function productRules(p: RuleInput, ctx: z.RefinementCtx) {
  if (p.sellable === false && p.rentable === false) {
    ctx.addIssue({ code: 'custom', path: ['rentable'], message: 'Choose rent, sale or both.' });
  }
  if (p.sellable && p.salePrice == null) ctx.addIssue({ code: 'custom', path: ['salePrice'], message: 'Enter the sale price.' });
  else if (p.sellable && p.salePrice === 0) ctx.addIssue({ code: 'custom', path: ['salePrice'], message: 'Enter a sale price above zero.' });
  if (p.rentable && p.rentalPrice == null) ctx.addIssue({ code: 'custom', path: ['rentalPrice'], message: 'Enter the rental price.' });
  else if (p.rentable && p.rentalPrice === 0) ctx.addIssue({ code: 'custom', path: ['rentalPrice'], message: 'Enter a rental price above zero.' });
  if (p.tracking === 'unique' && p.stockQty !== undefined && p.stockQty !== 1) {
    ctx.addIssue({ code: 'custom', path: ['stockQty'], message: 'A one-of-a-kind item has a stock of 1. Choose “Several identical units” for more.' });
  }
}

export const productCreateSchema = productFields.superRefine(productRules);

/** The same cross-field rules on a whole product after a PATCH is merged into it (server, B3). */
export const productStateSchema = z.custom<RuleInput>((v) => typeof v === 'object' && v !== null).superRefine(productRules);

/** Optional fields a PATCH can clear: JSON drops undefined, so clearing sends null. */
export const CLEARABLE_PRODUCT_FIELDS = ['description', 'salePrice', 'rentalPrice', 'depositAmount', 'costPrice', 'bufferDays', 'size', 'colour'] as const;
const clearable = Object.fromEntries(CLEARABLE_PRODUCT_FIELDS.map((k) => [k, productFields.shape[k].unwrap().nullable().optional()])) as {
  [K in (typeof CLEARABLE_PRODUCT_FIELDS)[number]]: z.ZodOptional<z.ZodNullable<ReturnType<(typeof productFields.shape)[K]['unwrap']>>>;
};

export const productUpdateSchema = productFields
  .partial()
  .extend({
    ...clearable,
    version: z.number().int(),
    status: z.enum(PRODUCT_STATUSES).optional(),
    /** Required by the server for out_of_service (audited). */
    reason: z.string().trim().max(300).optional(),
    /** E19: deactivating a product with future bookings needs an explicit yes. */
    confirmFutureBookings: z.boolean().optional(),
  })
  .superRefine(productRules);

export const PRODUCT_BULK_ACTIONS = ['activate', 'deactivate', 'set_category'] as const;

/** POST /api/products/bulk (D-100). */
export const productBulkSchema = z
  .object({
    ids: z.array(ObjectId).min(1, 'Select at least one product.').max(500, 'Select 500 products or fewer.'),
    action: z.enum(PRODUCT_BULK_ACTIONS),
    category: ObjectId.optional(),
    confirmFutureBookings: z.boolean().optional(),
  })
  .refine((b) => b.action !== 'set_category' || b.category !== undefined, { message: 'Choose a category.', path: ['category'] });

const DAY_MS = 86_400_000;
const spanDays = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
/** Longest range an availability read covers (api-contract §3 B5). */
export const AVAILABILITY_MAX_DAYS = 400;

/** GET /api/products/[id]/availability */
export const availabilityQuerySchema = z
  .object({ from: DateOnly, to: DateOnly })
  .refine((q) => q.from <= q.to, { message: 'Start must be on or before the end.', path: ['to'] })
  .refine((q) => spanDays(q.from, q.to) <= AVAILABILITY_MAX_DAYS, { message: `Ask for ${AVAILABILITY_MAX_DAYS} days or fewer.`, path: ['to'] });

/** A query-string value: an empty one counts as absent. */
const param = <S extends z.ZodType>(schema: S) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

/** Most products one `ids=` list may name (labels page chunks, D-104). */
export const PRODUCT_IDS_MAX = 100;
const idList = z
  .string()
  .max(PRODUCT_IDS_MAX * 25)
  .transform((v) => [...new Set(v.split(',').filter(Boolean))])
  .pipe(z.array(ObjectId).max(PRODUCT_IDS_MAX, `Ask for ${PRODUCT_IDS_MAX} products or fewer.`));

/** GET /api/products (api-contract §3 B3): search, filters and an optional free-dates filter (D-101). */
export const productListQuerySchema = Page.extend({
  /** Name, SKU or barcode (D-99). */
  q: param(z.string().trim().max(100)),
  category: param(ObjectId),
  mode: param(z.enum(['rent', 'sale'])),
  status: param(z.enum(PRODUCT_STATUSES)),
  size: param(z.string().trim().max(20)),
  colour: param(z.string().trim().max(40)),
  availableFrom: param(DateOnly),
  availableTo: param(DateOnly),
  ids: param(idList),
})
  .refine((q) => (q.availableFrom === undefined) === (q.availableTo === undefined), { message: 'Choose both dates.', path: ['availableTo'] })
  .refine((q) => !q.availableFrom || !q.availableTo || q.availableFrom <= q.availableTo, { message: 'Start must be on or before the end.', path: ['availableTo'] })
  .refine((q) => !q.availableFrom || !q.availableTo || spanDays(q.availableFrom, q.availableTo) <= AVAILABILITY_MAX_DAYS, { message: `Choose ${AVAILABILITY_MAX_DAYS} days or fewer.`, path: ['availableTo'] });

/** GET /api/products/labels?ids= (the B3 prompt): label fields only. */
export const productLabelsQuerySchema = z.object({ ids: idList.refine((ids) => ids.length > 0, 'Choose at least one product.') });

export type ProductStatus = (typeof PRODUCT_STATUSES)[number];
export type ProductImage = z.infer<typeof productImageSchema>;
export type ProductCreateInput = z.infer<typeof productCreateSchema>;
export type ProductUpdateInput = z.infer<typeof productUpdateSchema>;
export type ProductBulkInput = z.infer<typeof productBulkSchema>;
export type ProductListParams = z.infer<typeof productListQuerySchema>;
