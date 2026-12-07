import { z } from 'zod';
import { NOTIFICATION_STATUSES, NOTIFICATION_TYPES } from '@/lib/notifications/constants';
import { DateOnly, ObjectId, Page } from './common';

/* Customer WhatsApp messages (docs/whatsapp/plan.md §9): the log page, the monthly counts, a resend. */

export const notificationListQuerySchema = z.object({
  ...Page.shape,
  /** A status, or `skipped` (any skip) / `problem` (failed or skipped). */
  status: z.union([z.enum(NOTIFICATION_STATUSES), z.literal('skipped'), z.literal('problem')]).optional(),
  type: z.enum(NOTIFICATION_TYPES).optional(),
  bookingId: ObjectId.optional(),
  orderId: ObjectId.optional(),
  customerId: ObjectId.optional(),
  from: DateOnly.optional(),
  to: DateOnly.optional(),
});
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

export const notificationStatsQuerySchema = z.object({
  /** YYYY-MM in the store's timezone; default this month. */
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month like 2026-12.').optional(),
});
