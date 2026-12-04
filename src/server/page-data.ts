import 'server-only';
import { headers } from 'next/headers';

/*
 * First data for a page (docs/performance, D-381). A screen used to render a skeleton, wait for
 * its JavaScript, then call /api/… over the network, where the session was checked again. A
 * page now starts those same reads while it renders and streams the answers with the HTML
 * (src/components/QuerySeed.tsx).
 *
 * The read is the route's own GET handler, called in this process with this page request's
 * headers: the same apiRoute pipeline (session, permission, rate limit, audit, response shape)
 * as the browser's request, with no network hop and no second copy of the handler's rules.
 * Only GET: nothing that changes data runs here.
 */

type GetHandler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

/**
 * The JSON body `get` answers for `path` (with its query string), or null for anything but 200 or
 * on any error: the screen then makes the request itself, exactly as before.
 */
export async function routeJson<T = unknown>(get: GetHandler, path: string, params: Record<string, string> = {}): Promise<T | null> {
  try {
    const h = await headers();
    const req = new Request(new URL(path, `http://${h.get('host') ?? 'localhost'}`), { method: 'GET', headers: new Headers(h) });
    const res = await get(req, { params: Promise.resolve(params) });
    return res.status === 200 ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}
