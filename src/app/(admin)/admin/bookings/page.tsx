import type { Metadata } from 'next';
import { GET as countsGet } from '@/app/api/bookings/counts/route';
import { GET as bookingsGet } from '@/app/api/bookings/route';
import { QuerySeed, type Seeds } from '@/components/QuerySeed';
import { LIST_PAGE_SIZE, pagedKey } from '@/lib/query-keys';
import { one, type SearchParams } from '@/lib/search-params';
import { BookingsList, type BookingFilters } from './BookingsList';
import { requirePageAuth } from '@/server/page-auth';
import { routeJson } from '@/server/page-data';

export const metadata: Metadata = { title: 'Bookings' };

const KEYS = ['q', 'tab', 'due', 'dates', 'from', 'to', 'view', 'cal', 'at'] as const;

export default async function BookingsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageAuth('bookings:read');
  const sp = await searchParams;
  const initial = Object.fromEntries(KEYS.map((k) => [k, one(sp[k]) ?? ''])) as unknown as BookingFilters;
  // The dashboard links with ?status=; it's the tab here.
  if (!initial.tab) initial.tab = one(sp.status) ?? 'all';
  // First reads for the unfiltered list (QuerySeed, docs/performance), under the keys BookingsList builds for it.
  const seeds: Seeds = {};
  const unfiltered = !initial.q && !initial.due && !initial.dates && !initial.from && !initial.to && initial.tab === 'all' && initial.view !== 'calendar';
  if (unfiltered) {
    seeds[pagedKey('bookings', {}, 1, LIST_PAGE_SIZE.bookings)] = routeJson(bookingsGet, `/api/bookings?page=1&pageSize=${LIST_PAGE_SIZE.bookings}`);
    seeds['booking-counts:{}'] = routeJson(countsGet, '/api/bookings/counts');
  }
  return (
    <QuerySeed seeds={seeds}>
      <BookingsList key={JSON.stringify(initial)} initial={initial} />
    </QuerySeed>
  );
}
