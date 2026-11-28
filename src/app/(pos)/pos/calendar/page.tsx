import type { Metadata } from 'next';
import BookingsPage from '@/app/(admin)/admin/bookings/page';
import type { SearchParams } from '@/lib/search-params';
import { requirePageAuth } from '@/server/page-auth';

/* D-212, D-213: the POS "Calendar" is the bookings screen opened on its calendar (any ?view= in the URL wins). */
export const metadata: Metadata = { title: 'Calendar' };

export default async function CalendarPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageAuth('bookings:read');
  const sp = await searchParams;
  return BookingsPage({ searchParams: Promise.resolve({ view: 'calendar', ...sp }) });
}
