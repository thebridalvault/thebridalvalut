import { ApiError } from '../errors';

/*
 * Mock behaviour switches (api-contract.md §6, D-72). Read from the page URL:
 *   ?scenario=slow       2.5 s latency on every call
 *   ?scenario=error      every call fails with INTERNAL
 *   ?scenario=offline    every call fails with NETWORK (also when the browser is offline)
 *   ?scenario=empty      lists come back empty; the dashboard is a quiet day
 *   ?scenario=conflict   saves fail with their conflict code (STALE_VERSION, LAST_ADMIN, …)
 *   ?scenario=bulk       seed 1,200 extra products (read when the mock DB is first built, D-106)
 * Values combine: ?scenario=slow,empty
 */
export type Scenario = 'slow' | 'error' | 'offline' | 'empty' | 'conflict' | 'bulk';

export function scenarios(): Set<Scenario> {
  if (typeof window === 'undefined') return new Set();
  const raw = new URLSearchParams(window.location.search).get('scenario') ?? '';
  return new Set(raw.split(',').map((s) => s.trim()).filter(Boolean) as Scenario[]);
}

export const isScenario = (s: Scenario) => scenarios().has(s);

/** Latency plus the failure scenarios. Call first in every mock function. */
export async function simulate(): Promise<void> {
  const s = scenarios();
  // A fast API answers in roughly 80–180 ms; ?scenario=slow tests the loading states (D-97).
  await new Promise((r) => setTimeout(r, s.has('slow') ? 2500 : 80 + Math.random() * 100));
  if (s.has('offline') || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    throw new ApiError('NETWORK', 'We couldn’t reach the server. Check the connection and try again.');
  }
  if (s.has('error')) throw new ApiError('INTERNAL', 'Something went wrong on our side. Try again in a moment.', 500, { requestId: 'mock-req-500' });
}

export function paginate<T>(rows: T[], page = 1, pageSize = 25) {
  const size = Math.min(Math.max(1, pageSize), 100);
  const total = isScenario('empty') ? 0 : rows.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(1, page), pageCount);
  return { items: total ? rows.slice((p - 1) * size, p * size) : [], page: p, pageSize: size, total };
}

export const clone = <T>(v: T): T => structuredClone(v);
