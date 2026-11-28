import type { Metadata } from 'next';
import { one, type SearchParams } from '@/lib/search-params';
import { StaffManagement } from './StaffManagement';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Staff' };

/* `?invite=1&name=&email=` (from an access-request email, D-344) opens the invite form filled in. */
export default async function StaffPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageAuth('users:manage');
  const sp = await searchParams;
  const prefill = one(sp.invite) === '1' ? { name: (one(sp.name) ?? '').slice(0, 80), email: (one(sp.email) ?? '').slice(0, 254) } : undefined;
  return <StaffManagement invitePrefill={prefill} />;
}
