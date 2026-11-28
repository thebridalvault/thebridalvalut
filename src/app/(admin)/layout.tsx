import type { ReactNode } from 'react';
import { requirePageAuth } from '@/server/page-auth';
import { AdminShell } from '@/components/shells/AdminShell';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  // Signed-in Staff or Admin; each page then checks its own permission (Staff reach only bookings and customers, D-140).
  await requirePageAuth('session:self');
  return <AdminShell>{children}</AdminShell>;
}
