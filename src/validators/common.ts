import { z } from 'zod';

/* Shared primitives (api-contract.md §1). */
export const ObjectId = z.string().regex(/^[a-f0-9]{24}$/, 'Invalid id.');
export const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
/** Integer minor units. */
export const Money = z.number().int('Use whole minor units.').nonnegative('Can’t be negative.');
/** Integer basis points: 1800 = 18%. */
export const BasisPoints = z.number().int().min(0).max(10_000, 'Use 100% or less.');
export const Page = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type PageInput = z.input<typeof Page>;
