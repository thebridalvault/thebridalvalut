'use client';

import { useState } from 'react';
import { AlertCircle, ArrowUpRight, CalendarPlus, Clock, PackageCheck, RefreshCw, Sparkles, Wallet } from 'lucide-react';
import { BookingDrawer } from '@/components/admin/LazyBookingDrawer';
import { KpiCard } from '@/components/admin/KpiCard';
import { PageHeader } from '@/components/admin/PageHeader';
import { RevenueCard } from '@/components/admin/RevenueCard';
import { RoleGate } from '@/components/auth/RoleGate';
import { FailedMessagesCard } from '@/components/notifications/FailedMessagesCard';
import { StoreMoney, useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { useOnline } from '@/hooks/useOnline';
import { useQuery } from '@/hooks/useQuery';
import { api, errorMessage } from '@/services';
import { AttentionCard } from './AttentionCard';
import { RecentBookingsCard } from './RecentBookingsCard';
import { ScheduleCard } from './ScheduleCard';

const REFRESH_MS = 60_000;

/** AD-01. Every section loads, fails and empties on its own; a failed refresh keeps the last figures. */
export function Dashboard() {
  // Polls every minute while the tab is visible; SWR pauses it when hidden.
  const { data, error, loading, reload } = useQuery('dashboard', () => api.dashboard.get(), { refreshInterval: REFRESH_MS });
  const { day, instant } = useStore();
  const online = useOnline();
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [drawerUsed, setDrawerUsed] = useState(false);
  const openBooking = (id: string) => {
    setDrawerUsed(true);
    setBookingId(id);
  };

  const k = data?.kpis;
  const sectionError = error && !data ? { message: errorMessage(error), onRetry: reload } : null;
  const kpiLoading = loading && !data;
  const asOf = data ? instant(data.asOf, { hour: 'numeric', minute: '2-digit' }) : null;
  const quiet = k && !k.pickupsToday && !k.dueBackToday && !k.overdueReturns && !k.activeRentals && data.alerts.length === 0;
  const weekDelta = k ? k.newBookingsThisWeek - k.newBookingsLastWeek : 0;

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={data ? `${day(data.today, { weekday: 'long', day: 'numeric', month: 'long' })} · updated ${asOf}` : 'Today at a glance'}
        actions={
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<RefreshCw className="size-4" />}
            loading={loading && Boolean(data)}
            loadingText="Refreshing"
            disabled={!online}
            disabledReason="You’re offline."
            onClick={reload}
          >
            Refresh
          </Button>
        }
      />

      <div className="flex flex-col gap-section">
        {data && !online && (
          <Alert tone="warning" title="Showing the last figures we loaded">
            You’re offline. These numbers are from {asOf} and will refresh when the connection is back.
          </Alert>
        )}
        {data && online && Boolean(error) && (
          <Alert tone="warning" title={`Showing figures from ${asOf}`} action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>}>
            We couldn’t refresh: {errorMessage(error)}
          </Alert>
        )}
        {quiet && (
          <Alert tone="info" title="A quiet day">
            Nothing to pick up, return or chase today.
          </Alert>
        )}

        <section aria-label="Key figures" aria-busy={kpiLoading || undefined}>
          {sectionError ? (
            <EmptyState tone="error" icon={<AlertCircle />} title="Couldn’t load today’s figures" description={sectionError.message} action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>} />
          ) : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
              <RoleGate roles={['admin']} optimistic>
                <KpiCard
                  label="Today’s revenue"
                  icon={<Wallet />}
                  loading={kpiLoading}
                  value={k?.revenueToday !== undefined ? <StoreMoney amount={k.revenueToday} /> : undefined}
                  detail={k?.depositsHeld !== undefined ? <>Deposits held <StoreMoney amount={k.depositsHeld} /></> : undefined}
                  href="/admin/reports"
                />
              </RoleGate>
              <KpiCard label="Active rentals" icon={<ArrowUpRight />} loading={kpiLoading} value={k?.activeRentals} detail={k && `${k.itemsOut} ${k.itemsOut === 1 ? 'item' : 'items'} out`} href="/admin/bookings?status=picked_up" />
              <KpiCard label="Due back today" icon={<PackageCheck />} loading={kpiLoading} value={k?.dueBackToday} detail={k && `${k.returnedToday} of ${k.dueBackToday} back`} href="/admin/bookings?due=return_today" />
              <KpiCard
                label="Overdue returns"
                icon={<Clock />}
                loading={kpiLoading}
                value={k?.overdueReturns}
                attention={k && k.overdueReturns > 0 ? 'Chase today' : undefined}
                detail="None late"
                href="/admin/bookings?due=overdue"
              />
              <KpiCard label="Items in cleaning" icon={<Sparkles />} loading={kpiLoading} value={k?.itemsInCleaning} detail="Back on the rail after the buffer" href="/admin/bookings?status=returned" />
              <KpiCard
                label="New bookings this week"
                icon={<CalendarPlus />}
                loading={kpiLoading}
                value={k?.newBookingsThisWeek}
                detail={k && (weekDelta === 0 ? 'Same as last week so far' : `${Math.abs(weekDelta)} ${weekDelta > 0 ? 'more' : 'fewer'} than last week so far`)}
                href="/admin/bookings"
              />
            </div>
          )}
        </section>

        <div className="grid gap-section xl:grid-cols-5">
          <div className="min-w-0 xl:col-span-3">
            <ScheduleCard data={data} loading={loading} error={sectionError} onOpenBooking={openBooking} />
          </div>
          <div className="min-w-0 xl:col-span-2">
            <AttentionCard data={data} loading={loading} error={sectionError} onOpenBooking={openBooking} />
          </div>
        </div>

        <RoleGate roles={['admin']} optimistic>
          <FailedMessagesCard onOpenBooking={openBooking} />
        </RoleGate>

        <RoleGate roles={['admin']} optimistic>
          <RevenueCard />
        </RoleGate>

        <RecentBookingsCard onOpenBooking={openBooking} />
      </div>

      {drawerUsed && <BookingDrawer bookingId={bookingId} onClose={() => setBookingId(null)} today={data?.today} />}
    </>
  );
}
