'use client';

import type { ReactNode } from 'react';
import type { Role } from '@/lib/auth';
import { useSession } from './SessionProvider';

export interface RoleGateProps {
  roles: Role[];
  children: ReactNode;
  /** Rendered for other roles, signed-out users and while the session loads. */
  fallback?: ReactNode;
}

/**
 * Hides UI from roles that can't use it, e.g. <RoleGate roles={['admin']}>Void invoice</RoleGate>.
 * Presentation only: the API enforces every permission (api-contract §1).
 */
export function RoleGate({ roles, children, fallback = null }: RoleGateProps) {
  const { session } = useSession();
  return <>{session && roles.includes(session.user.role) ? children : fallback}</>;
}
