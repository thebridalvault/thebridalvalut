import type { Viewport } from 'next';
import type { ReactNode } from 'react';
import { KioskShell } from '@/components/shells/KioskShell';

export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: 'cover' };

/*
 * K-01 pairing sits outside the kiosk layout (security.md §16): that layout requires a paired
 * device, and an unpaired tablet must still reach this page. Public; no kiosk session.
 */
export default function KioskPairLayout({ children }: { children: ReactNode }) {
  return <KioskShell>{children}</KioskShell>;
}
