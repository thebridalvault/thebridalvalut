import type { AvailabilityCheckInput } from '@/validators/booking';
import { API_MODE } from './config';
import { http } from './http';
import { lazyService } from './lazy';
import type { AvailabilityCheckResult } from './types';

/** api-contract.md §3.4 */
export interface AvailabilityService {
  /**
   * POST /api/availability/check: advisory, no lock (E1). Same overlap rule as checkout. Sale
   * lines are accepted too (D-121); earlier lines of the cart count as taken for later ones.
   */
  check(input: AvailabilityCheckInput): Promise<AvailabilityCheckResult>;
}

const liveAvailability: AvailabilityService = {
  check: (input) => http.post('/api/availability/check', input),
};

export const availability: AvailabilityService =
  API_MODE === 'live' ? liveAvailability : lazyService(() => import('./mock/availability-check').then((m) => m.mockAvailability));
