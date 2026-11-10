import { z } from 'zod';

/* Product categories (D-80). Products reference a category by id, so a rename touches one document. */
export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter a category name.').max(40, 'Use 40 characters or fewer.'),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;
