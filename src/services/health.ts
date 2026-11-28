import { http } from './http';

/* GET /api/health (B0, G-14): the offline banner polls it (see useOnline). */
export interface Health {
  ok: true;
  time: string;
}

export const health = {
  check: () => http.get<Health>('/api/health'),
};
