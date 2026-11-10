import type { StoreSettings, StoreSettingsUpdateInput } from '@/validators/settings';
import { API_MODE } from './config';
import { http } from './http';
import { lazyService } from './lazy';
import type { PosSettings, PublicSettings } from './types';

/** api-contract.md §3.9 */
export interface SettingsService {
  /** GET /api/settings (Admin: full document with `version`). */
  get(): Promise<StoreSettings>;
  /** PATCH /api/settings: one or more sections + `version`. STALE_VERSION on mismatch. */
  update(input: StoreSettingsUpdateInput): Promise<StoreSettings>;
  /** GET /api/settings/public */
  getPublic(): Promise<PublicSettings>;
  /** GET /api/settings/pos (D-127): the register's subset, readable by Staff. */
  getPos(): Promise<PosSettings>;
}

const liveSettings: SettingsService = {
  get: () => http.get('/api/settings'),
  update: (input) => http.patch('/api/settings', input),
  getPublic: () => http.get('/api/settings/public'),
  getPos: () => http.get('/api/settings/pos'),
};

export const settings: SettingsService = API_MODE === 'live' ? liveSettings : lazyService(() => import('./mock/settings').then((m) => m.mockSettings));
