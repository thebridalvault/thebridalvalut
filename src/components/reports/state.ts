'use client';

import { useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { IsoDay } from '@/lib/day';
import { isCompareMode, isPreset, type CompareMode, type ReportPreset, type RevenueGroup } from '@/lib/reports';
import { REPORT_NAMES, type ReportName, type ReportQuery } from '@/services/reports';

/*
 * Reports page state lives in the URL (D-203), so a link or a reload opens the same report:
 *   /admin/reports?tab=items&range=last_month&compare=last_year
 *   /admin/reports?range=custom&from=2026-10-01&to=2026-10-15&group=week
 */

export interface ReportState {
  tab: ReportName;
  preset: ReportPreset | 'custom';
  from?: IsoDay;
  to?: IsoDay;
  compare: CompareMode;
  /** Revenue only; null = picked from the period's length. */
  group: RevenueGroup | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function parseReportState(sp: URLSearchParams): ReportState {
  const tab = sp.get('tab');
  const range = sp.get('range') ?? '';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const custom = range === 'custom' && DAY.test(from) && DAY.test(to) && from <= to;
  const compare = sp.get('compare') ?? '';
  const group = sp.get('group');
  return {
    tab: REPORT_NAMES.includes(tab as ReportName) ? (tab as ReportName) : 'revenue',
    preset: custom ? 'custom' : isPreset(range) ? range : '30d',
    ...(custom ? { from, to } : {}),
    compare: isCompareMode(compare) ? compare : 'previous',
    group: group === 'day' || group === 'week' || group === 'month' ? group : null,
  };
}

/** The range part of the query, as the service and the cache key take it. */
export function reportQuery(s: ReportState): ReportQuery {
  return s.preset === 'custom' && s.from && s.to ? { from: s.from, to: s.to, compare: s.compare } : { preset: s.preset === 'custom' ? '30d' : s.preset, compare: s.compare };
}

/** Day for a month or less, week up to about four months, month beyond. */
export function autoGroup(s: ReportState): RevenueGroup {
  if (s.preset === 'custom' && s.from && s.to) {
    const days = (Date.parse(s.to) - Date.parse(s.from)) / 86_400_000 + 1;
    return days <= 31 ? 'day' : days <= 120 ? 'week' : 'month';
  }
  return s.preset === '90d' ? 'week' : s.preset === 'this_year' || s.preset === '12m' ? 'month' : 'day';
}

export function useReportState(): [ReportState, (patch: Partial<ReportState>) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const state = parseReportState(new URLSearchParams(params));
  const set = useCallback(
    (patch: Partial<ReportState>) => {
      const next = { ...parseReportState(new URLSearchParams(params)), ...patch };
      const sp = new URLSearchParams();
      if (next.tab !== 'revenue') sp.set('tab', next.tab);
      if (next.preset !== '30d') sp.set('range', next.preset);
      if (next.preset === 'custom' && next.from && next.to) {
        sp.set('from', next.from);
        sp.set('to', next.to);
      }
      if (next.compare !== 'previous') sp.set('compare', next.compare);
      if (next.group) sp.set('group', next.group);
      router.replace(`${pathname}${sp.size ? `?${sp}` : ''}`, { scroll: false });
    },
    [params, pathname, router]
  );
  return [state, set];
}
