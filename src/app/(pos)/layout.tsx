import type { ReactNode } from 'react';
import { requirePageAuth } from '@/server/page-auth';
import { PosShell } from '@/components/shells/PosShell';

// No page transition on the POS: motion must never delay input.
export default async function PosLayout({ children }: { children: ReactNode }) {
  // Signed-in Staff or Admin; each page then checks its own permission.
  await requirePageAuth('session:self');
  return <PosShell>{children}</PosShell>;
}
