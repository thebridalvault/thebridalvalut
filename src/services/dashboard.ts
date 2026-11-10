import { API_MODE } from './config';
import { http } from './http';
import { lazyService } from './lazy';
import type { DashboardDTO } from './types';

/** api-contract.md §3.9 (D-77). */
export interface DashboardService {
  /** GET /api/dashboard: money fields omitted for Staff (OQ-18). */
  get(): Promise<DashboardDTO>;
}

const liveDashboard: DashboardService = {
  get: () => http.get('/api/dashboard'),
};

export const dashboard: DashboardService = API_MODE === 'live' ? liveDashboard : lazyService(() => import('./mock/dashboard').then((m) => m.mockDashboard));
