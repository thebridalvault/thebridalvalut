import type { ReactNode } from 'react';
import { PosShell } from '@/components/shells/PosShell';

// No page transition on the POS: motion must never delay input.
export default function PosLayout({ children }: { children: ReactNode }) {
  return <PosShell>{children}</PosShell>;
}
