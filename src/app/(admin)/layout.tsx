import type { ReactNode } from 'react';
import { GET as publicSettings } from '@/app/api/settings/public/route';
import { QuerySeed } from '@/components/QuerySeed';
import { AdminShell } from '@/components/shells/AdminShell';
import { PUBLIC_SETTINGS_KEY } from '@/lib/query-keys';
import { requirePageAuth } from '@/server/page-auth';
import { routeJson } from '@/server/page-data';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  // Signed-in Staff or Admin; each page then checks its own permission (Staff reach only bookings and customers, D-140).
  await requirePageAuth('session:self');
  // The store's currency and timezone come with the page (QuerySeed, docs/performance).
  return (
    <QuerySeed seeds={{ [PUBLIC_SETTINGS_KEY]: routeJson(publicSettings, '/api/settings/public') }}>
      <AdminShell>{children}</AdminShell>
    </QuerySeed>
  );
}
