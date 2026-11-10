import { ApiError } from './errors';

/*
 * Live transport: JSON over fetch to the route handlers in api-contract.md §3.
 * Only services call this; screens never call fetch directly (CLAUDE.md).
 */

/** Flat query object; undefined, null and empty values are dropped. */
type Query = object;

interface RequestOptions {
  query?: Query;
  body?: unknown;
  /** Money-moving POSTs (api-contract §1). */
  idempotencyKey?: string;
}

function toQueryString(query?: Query): string {
  if (!query) return '';
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query) as [string, unknown][]) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : '';
}

async function request<T>(method: string, path: string, { query, body, idempotencyKey }: RequestOptions = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${path}${toQueryString(query)}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('NETWORK', 'We couldn’t reach the server. Check the connection and try again.');
  }
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => null)) as { error?: { code: string; message: string; details?: Record<string, unknown> } } | null;
  if (!res.ok) {
    const err = json?.error;
    throw new ApiError(err?.code ?? 'INTERNAL', err?.message ?? 'Something went wrong on our side. Try again in a moment.', res.status, err?.details);
  }
  return json as T;
}

export const http = {
  get: <T>(path: string, query?: Query) => request<T>('GET', path, { query }),
  post: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, 'body'>) => request<T>('POST', path, { ...opts, body }),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, { body }),
  delete: <T = void>(path: string) => request<T>('DELETE', path),
};
