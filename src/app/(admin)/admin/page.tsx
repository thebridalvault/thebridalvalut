import type { Metadata } from 'next';
import { GET as bookingsGet } from '@/app/api/bookings/route';
import { GET as dashboardGet } from '@/app/api/dashboard/route';
import { GET as reportGet } from '@/app/api/reports/[name]/route';
import { Seeded } from '@/components/QuerySeed';
import { DEFAULT_REVENUE_RANGE, LIST_PAGE_SIZE, recentBookingsKey, revenueKey } from '@/lib/query-keys';
import { Dashboard } from './Dashboard';
import { requirePageAuth } from '@/server/page-auth';
import { routeJson } from '@/server/page-data';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function AdminDashboardPage() {
  await requirePageAuth(['admin:access', 'dashboard:read']);
  // Its three cards' first reads, the same requests the cards make (QuerySeed, docs/performance). Seeded: the
  // dashboard's own loading state (title, card frames) shows while they stream, not the full-page skeleton.
  const seeds = {
    dashboard: routeJson(dashboardGet, '/api/dashboard'),
    [revenueKey(DEFAULT_REVENUE_RANGE)]: routeJson(reportGet, `/api/reports/revenue?days=${DEFAULT_REVENUE_RANGE}`, { name: 'revenue' }),
    [recentBookingsKey(1)]: routeJson(bookingsGet, `/api/bookings?page=1&pageSize=${LIST_PAGE_SIZE.recentBookings}`),
  };
  return (
    <Seeded seeds={seeds}>
      <Dashboard />
    </Seeded>
  );
}
