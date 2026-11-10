import type { Role } from './types';

export const ROLE_HOME: Record<Role, string> = { admin: '/admin', staff: '/pos' };

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/** Admin-area screens Staff use too: bookings and customers after the sale (D-140). */
export const STAFF_ADMIN_PATHS = ['/admin/bookings', '/admin/customers'];

/** Can this role open this path? Mirrors the proxy rules (screen-inventory §0). */
export function roleCanAccess(role: Role, path: string): boolean {
  if (under(path, '/admin')) return role === 'admin' || STAFF_ADMIN_PATHS.some((p) => under(path, p));
  return true;
}

/**
 * Where to go after sign-in: `next` if it is a same-site path the role may open and
 * not an auth page, otherwise the role's home (Admin -> /admin, Staff -> /pos).
 */
export function postLoginPath(role: Role, next: string | null | undefined): string {
  if (next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\')) {
    const path = next.split(/[?#]/)[0]!;
    const isAuthPage = AUTH_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
    if (!isAuthPage && roleCanAccess(role, path)) return next;
  }
  return ROLE_HOME[role];
}

export const AUTH_PATHS = ['/login', '/setup', '/signup', '/accept-invite', '/forgot-password', '/reset-password', '/unauthorized'];
