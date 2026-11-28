import type { ReactNode } from 'react';
import { AccountShell } from '@/components/shells/AccountShell';
import { requirePageAuth } from '@/server/page-auth';

export default async function AccountLayout({ children }: { children: ReactNode }) {
  // Any signed-in person; their own account only (session:self). Exempt from the first-sign-in password gate (D-343).
  const ctx = await requirePageAuth('session:self');
  return <AccountShell role={ctx.user.role}>{children}</AccountShell>;
}
