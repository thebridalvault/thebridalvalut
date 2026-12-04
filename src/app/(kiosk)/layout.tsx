import type { Viewport } from 'next';
import type { ReactNode } from 'react';
import { GET as kioskSettings } from '@/app/api/kiosk/settings/route';
import { KioskSession } from '@/components/kiosk/KioskSession';
import { QuerySeed } from '@/components/QuerySeed';
import { KioskShell } from '@/components/shells/KioskShell';
import { kioskKeys } from '@/lib/query-keys';
import { requireDeviceOrAdmin } from '@/server/page-auth';
import { routeJson } from '@/server/page-data';

/* D-180: the kiosk page never zooms (the gallery has its own pinch zoom). Customers can't change the device's settings anyway. */
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: 'cover' };

/* B6: a paired device (checked in the database) or an Admin previewing; anyone else goes to /kiosk/pair. */
export default async function KioskLayout({ children }: { children: ReactNode }) {
  await requireDeviceOrAdmin();
  return (
    <QuerySeed seeds={{ [kioskKeys.settings]: routeJson(kioskSettings, '/api/kiosk/settings') }}>
      <KioskShell>
        <KioskSession>{children}</KioskSession>
      </KioskShell>
    </QuerySeed>
  );
}
