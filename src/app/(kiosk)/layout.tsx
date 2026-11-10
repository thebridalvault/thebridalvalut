import type { Viewport } from 'next';
import type { ReactNode } from 'react';
import { KioskSession } from '@/components/kiosk/KioskSession';
import { KioskShell } from '@/components/shells/KioskShell';

/* D-180: the kiosk page never zooms (the gallery has its own pinch zoom). Customers can't change the device's settings anyway. */
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: 'cover' };

export default function KioskLayout({ children }: { children: ReactNode }) {
  return (
    <KioskShell>
      <KioskSession>{children}</KioskSession>
    </KioskShell>
  );
}
