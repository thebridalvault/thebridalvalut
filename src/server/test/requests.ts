import type { UserActor } from '../actor';
import { setSessionResolver } from '../session';

/* Request builders for apiRoute tests. A test session travels in a header only tests read. */
export const ORIGIN = 'http://localhost:3000';

export function useTestSessions() {
  setSessionResolver(async (req) => {
    const raw = req.headers.get('x-test-user');
    return raw ? (JSON.parse(raw) as UserActor) : null;
  });
}

export const staff: UserActor = { type: 'user', id: '66010000000000000000000a', role: 'staff', sid: 's-staff' };
export const admin: UserActor = { type: 'user', id: '66010000000000000000000b', role: 'admin', sid: 's-admin' };

export function request(
  path: string,
  { method = 'GET', user, body, headers = {}, origin = ORIGIN }: { method?: string; user?: UserActor; body?: unknown; headers?: Record<string, string>; origin?: string | null } = {}
) {
  const h: Record<string, string> = { ...headers };
  if (user) h['x-test-user'] = JSON.stringify(user);
  if (origin && method !== 'GET') h.origin = origin;
  if (body !== undefined) h['content-type'] = 'application/json';
  return new Request(`${ORIGIN}${path}`, { method, headers: h, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
}

export async function read(res: Response): Promise<{ status: number; body: any; headers: Headers }> {
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}
