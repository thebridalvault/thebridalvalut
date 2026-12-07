import type { Metadata } from 'next';
import { one, type SearchParams } from '@/lib/search-params';
import { requirePageAuth } from '@/server/page-auth';
import { NotificationsLog } from './NotificationsLog';

export const metadata: Metadata = { title: 'Messages' };

/* Customer WhatsApp messages (docs/whatsapp/plan.md §9, §11): the log with filters and this month's counts. */
export default async function NotificationsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageAuth('notifications:read');
  const sp = await searchParams;
  const status = one(sp.status) ?? '';
  const type = one(sp.type) ?? '';
  return <NotificationsLog key={`${status}|${type}`} initialStatus={status} initialType={type} />;
}
