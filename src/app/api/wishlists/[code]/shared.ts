import { z } from 'zod';

/** A code as staff type it: case and spaces don't matter. Anything else is a miss (WISHLIST_NOT_FOUND). */
export const codeParams = z.object({ code: z.string().max(32).transform((v) => v.replace(/\s/g, '').toUpperCase()) });
