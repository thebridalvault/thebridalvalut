import { http } from './http';
import type { DashboardDTO } from './types';

/** api-contract.md §3.9 (D-77). */
export interface DashboardService {
  /** GET /api/dashboard: money fields omitted for Staff (OQ-18). */
  get(): Promise<DashboardDTO>;
}

const liveDashboard: DashboardService = {
  get: () => http.get('/api/dashboard'),
};

export const dashboard: DashboardService = liveDashboard;
