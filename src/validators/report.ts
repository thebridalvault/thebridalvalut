import { z } from 'zod';
import { COMPARE_MODES, REPORT_PRESETS, type CompareMode, type ReportPreset, type ReportRange, type RevenueGroup } from '@/lib/reports';
import { DateOnly } from './common';

/*
 * GET /api/reports/[name] (api-contract §3 B7, D-203). The wire form the reports service sends
 * (src/services/reports.ts reportParams): ?preset= | ?from&to | ?days=, &compare=, &group=,
 * &format=csv. The period is resolved on the server against the store's today (D-93).
 */

export const REPORT_NAMES = ['revenue', 'items', 'balances', 'overdue', 'staff'] as const;
export type ReportName = (typeof REPORT_NAMES)[number];

const PRESET_VALUES = REPORT_PRESETS.map((p) => p.value) as [string, ...string[]];
const COMPARE_VALUES = COMPARE_MODES.map((c) => c.value) as [string, ...string[]];

export const reportQuerySchema = z
  .object({
    preset: z.enum(PRESET_VALUES).optional(),
    from: DateOnly.optional(),
    to: DateOnly.optional(),
    days: z.coerce.number().int().min(1, 'Choose between 1 and 366 days.').max(366, 'Choose between 1 and 366 days.').optional(),
    compare: z.enum(COMPARE_VALUES).optional(),
    group: z.enum(['day', 'week', 'month']).optional(),
    format: z.enum(['json', 'csv']).default('json'),
  })
  .superRefine((q, ctx) => {
    if ((q.from === undefined) !== (q.to === undefined)) ctx.addIssue({ code: 'custom', path: [q.from ? 'to' : 'from'], message: 'Choose both a start and an end date.' });
    if (q.from && q.to && q.from > q.to) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Choose a start date on or before the end date, within two years.' });
  })
  .transform((q) => {
    // One range: explicit days win, then a day count, then a preset; nothing given = the last 30 days.
    const range: ReportRange = q.from && q.to ? { from: q.from, to: q.to } : q.days ? { days: q.days } : { preset: (q.preset ?? '30d') as ReportPreset };
    return { ...range, compare: (q.compare ?? 'none') as CompareMode, group: (q.group ?? 'day') as RevenueGroup, format: q.format };
  });

export type ReportQueryData = z.output<typeof reportQuerySchema>;

export const reportParamsSchema = z.object({ name: z.string().max(40) });
