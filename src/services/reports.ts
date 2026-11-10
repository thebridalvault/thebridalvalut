import type { IsoDay } from '@/lib/day';
import { API_MODE } from './config';
import { http } from './http';
import { lazyService } from './lazy';
import type { RevenueReport } from './types';

/** api-contract.md §3.9 GET /api/reports/[report] (Admin). Phase 4a adds `revenue` (D-78). */
export interface ReportsService {
  /**
   * GET /api/reports/revenue?from&to, or ?days=N for the N store-local days ending today
   * (the server owns "today", so the client needn't load settings first; D-93).
   */
  revenue(query: { from: IsoDay; to: IsoDay } | { days: number }): Promise<RevenueReport>;
}

const liveReports: ReportsService = {
  revenue: (query) => http.get('/api/reports/revenue', query),
};

export const reports: ReportsService = API_MODE === 'live' ? liveReports : lazyService(() => import('./mock/reports').then((m) => m.mockReports));
