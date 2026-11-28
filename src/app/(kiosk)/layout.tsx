import type { Viewport } from 'next';
import type { ReactNode } from 'react';
import { KioskSession } from '@/components/kiosk/KioskSession';
import { KioskShell } from '@/components/shells/KioskShell';
import { requireDeviceOrAdmin } from '@/server/page-auth';

/* D-180: the kiosk page never zooms (the gallery has its own pinch zoom). Customers can't change the device's settings anyway. */
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: 'cover' };

/* B6: a paired device (checked in the database) or an Admin previewing; anyone else goes to /kiosk/pair. */
export default async function KioskLayout({ children }: { children: ReactNode }) {
  await requireDeviceOrAdmin();
  return (
    <KioskShell>
      <KioskSession>{children}</KioskSession>
    </KioskShell>
  );
}
