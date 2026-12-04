import type { ReactNode } from 'react';
import { GET as publicSettings } from '@/app/api/settings/public/route';
import { QuerySeed } from '@/components/QuerySeed';
import { PosShell } from '@/components/shells/PosShell';
import { PUBLIC_SETTINGS_KEY } from '@/lib/query-keys';
import { requirePageAuth } from '@/server/page-auth';
import { routeJson } from '@/server/page-data';

// No page transition on the POS: motion must never delay input.
export default async function PosLayout({ children }: { children: ReactNode }) {
  // Signed-in Staff or Admin; each page then checks its own permission.
  await requirePageAuth('session:self');
  // The store's currency and timezone come with the page (QuerySeed, docs/performance).
  return (
    <QuerySeed seeds={{ [PUBLIC_SETTINGS_KEY]: routeJson(publicSettings, '/api/settings/public') }}>
      <PosShell>{children}</PosShell>
    </QuerySeed>
  );
}
