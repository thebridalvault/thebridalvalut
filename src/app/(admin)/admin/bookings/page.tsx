import type { Metadata } from 'next';
import { one, type SearchParams } from '@/lib/search-params';
import { BookingsList, type BookingFilters } from './BookingsList';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Bookings' };

const KEYS = ['q', 'tab', 'due', 'dates', 'from', 'to', 'view', 'cal', 'at'] as const;

export default async function BookingsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageAuth('bookings:read');
  const sp = await searchParams;
  const initial = Object.fromEntries(KEYS.map((k) => [k, one(sp[k]) ?? ''])) as unknown as BookingFilters;
  // The dashboard links with ?status=; it's the tab here.
  if (!initial.tab) initial.tab = one(sp.status) ?? 'all';
  return <BookingsList key={JSON.stringify(initial)} initial={initial} />;
}
