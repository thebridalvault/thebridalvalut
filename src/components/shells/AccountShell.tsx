import type { ReactNode } from 'react';
import type { Role } from '@/lib/auth';
import { AdminShell } from './AdminShell';
import { PosShell } from './PosShell';

/** /account/* (both roles): Admins see it in the admin shell, Staff in the POS bar they work in. The server passes the role. */
export function AccountShell({ role, children }: { role: Role; children: ReactNode }) {
  return role === 'staff' ? <PosShell>{children}</PosShell> : <AdminShell>{children}</AdminShell>;
}
