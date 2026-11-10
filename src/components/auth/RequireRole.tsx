'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ROLE_HOME, type Role } from '@/lib/auth';
import { useSession } from './SessionProvider';

/**
 * Route-level guard inside a layout, behind the proxy (D-90). Renders children while the
 * session loads (the proxy already let the request through) and a 403 panel if the
 * signed-in role isn't allowed. Presentation only: the API enforces every permission.
 */
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { session } = useSession();
  const router = useRouter();
  if (!session || roles.includes(session.user.role)) return <>{children}</>;
  const role = session.user.role;
  return (
    <EmptyState
      tone="error"
      size="comfortable"
      icon={<ShieldAlert />}
      title="This page is for admins"
      description={`You’re signed in as ${session.user.name} (${role === 'admin' ? 'Admin' : 'Staff'}). Ask an admin if you need something here.`}
      action={
        <Button variant="dark" rightIcon={<ArrowRight className="size-4" />} onClick={() => router.push(ROLE_HOME[role])}>
          {role === 'staff' ? 'Go to the POS' : 'Go to the dashboard'}
        </Button>
      }
    />
  );
}
