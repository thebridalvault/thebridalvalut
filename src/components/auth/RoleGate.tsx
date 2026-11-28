'use client';

import type { ReactNode } from 'react';
import type { Role } from '@/lib/auth';
import { useSession } from './SessionProvider';

export interface RoleGateProps {
  roles: Role[];
  children: ReactNode;
  /** Rendered for other roles, signed-out users and while the session loads. */
  fallback?: ReactNode;
  /**
   * Show the children while the session loads. For screens the proxy already limits to these
   * roles (e.g. the admin dashboard), so the layout doesn't jump when the session arrives (CLS).
   */
  optimistic?: boolean;
}

/**
 * Hides UI from roles that can't use it, e.g. <RoleGate roles={['admin']}>Void invoice</RoleGate>.
 * Presentation only: the API enforces every permission (api-contract §1).
 */
export function RoleGate({ roles, children, fallback = null, optimistic = false }: RoleGateProps) {
  const { session, status } = useSession();
  const show = session ? roles.includes(session.user.role) : optimistic && status === 'loading';
  return <>{show ? children : fallback}</>;
}
