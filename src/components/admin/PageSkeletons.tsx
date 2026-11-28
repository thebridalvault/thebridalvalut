import type { ReactNode } from 'react';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';

/*
 * Route-level loading UI (loading.tsx, D-96). Each mirrors its page's layout and shows the
 * real title, so navigation feels instant and nothing shifts when the page arrives.
 */

function Header({ title, actions = 0 }: { title: string; actions?: number }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-display-md font-medium text-fg">{title}</h1>
        <Skeleton shape="text" className="w-72" />
      </div>
      {actions > 0 && (
        <div className="flex gap-2">
          {Array.from({ length: actions }, (_, i) => (
            <Skeleton key={i} className="h-11 w-32" />
          ))}
        </div>
      )}
    </div>
  );
}

function Busy({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status" aria-busy="true" aria-label={`Loading ${label}`}>
      {children}
    </div>
  );
}

export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-md border border-line">
      <div className="h-row border-b border-line-strong bg-surface-muted" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-row items-center gap-6 border-b border-line px-3 last:border-b-0">
          <Skeleton shape="text" className="w-1/4" />
          <Skeleton shape="text" className="w-1/5" />
          <Skeleton shape="text" className="w-1/6" />
          <Skeleton shape="text" className="ml-auto w-20" />
        </div>
      ))}
    </div>
  );
}

export function TablePageSkeleton({ title, filters = 2, actions = 0 }: { title: string; filters?: number; actions?: number }) {
  return (
    <Busy label={title}>
      <Header title={title} actions={actions} />
      <div className="mb-3 flex flex-wrap gap-3">
        {Array.from({ length: filters }, (_, i) => (
          <div key={i} className="flex w-full flex-col gap-2 sm:w-48">
            <Skeleton shape="text" className="w-16" />
            <Skeleton className="h-control w-full" />
          </div>
        ))}
      </div>
      <TableSkeleton />
    </Busy>
  );
}

function KpiGrid({ count }: { count: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
      {Array.from({ length: count }, (_, i) => (
        <Card key={i} padding="sm" className="flex min-h-32 flex-col gap-3 p-4">
          <Skeleton shape="text" className="w-24" />
          <Skeleton className="h-8 w-20" />
          <Skeleton shape="text" className="w-32" />
        </Card>
      ))}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <Busy label="dashboard">
      <Header title="Dashboard" actions={1} />
      <div className="flex flex-col gap-section">
        <KpiGrid count={6} />
        <div className="grid gap-section xl:grid-cols-5">
          <Card padding="md" className="flex flex-col gap-4 xl:col-span-3">
            <Skeleton shape="text" className="w-48" />
            <TableSkeleton rows={5} />
          </Card>
          <Card padding="md" className="flex flex-col gap-4 xl:col-span-2">
            <Skeleton shape="text" className="w-40" />
            <Skeleton shape="text" lines={3} />
            <Skeleton shape="text" lines={3} />
          </Card>
        </div>
        <Card padding="md">
          <Skeleton className="h-72 w-full" />
        </Card>
      </div>
    </Busy>
  );
}

export function ReportsSkeleton() {
  return (
    <Busy label="reports">
      <Header title="Reports" actions={2} />
      <div className="flex flex-col gap-section">
        <Skeleton className="h-20 w-full" />
        <KpiGrid count={4} />
        <Card padding="md">
          <Skeleton className="h-72 w-full" />
        </Card>
      </div>
    </Busy>
  );
}

export function SettingsSkeleton() {
  return (
    <Busy label="settings">
      <Header title="Settings" />
      <Skeleton className="mb-4 h-11 w-full max-w-2xl" />
      <Card padding="lg" className="flex max-w-4xl flex-col gap-5">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} shape="text" lines={2} />
        ))}
      </Card>
    </Busy>
  );
}

function Crumb() {
  return <Skeleton shape="text" className="mb-3 w-40" />;
}

/** Product form (AD-03 / AD-04 edit): section cards in the same order as the form. */
export function ProductFormSkeleton({ title }: { title: string }) {
  return (
    <Busy label={title}>
      <Crumb />
      <Header title={title} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[12rem_minmax(0,1fr)]">
        <div className="hidden flex-col gap-2 xl:flex">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} shape="text" className="w-32" />
          ))}
        </div>
        <div className="flex flex-col gap-6">
          {[4, 2, 3, 2].map((lines, i) => (
            <Card key={i} padding="md" className="flex flex-col gap-4 p-5 md:p-6">
              <Skeleton shape="text" className="w-40" />
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {Array.from({ length: lines }, (_, j) => (
                  <div key={j} className="flex flex-col gap-2">
                    <Skeleton shape="text" className="w-20" />
                    <Skeleton className="h-control w-full" />
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      </div>
    </Busy>
  );
}

/** Product detail (AD-04): header, tabs, photo and facts. */
export function ProductDetailSkeleton() {
  return (
    <Busy label="product">
      <Crumb />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-9 w-80" />
          <Skeleton shape="text" className="w-56" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-11 w-24" />
          <Skeleton className="h-11 w-32" />
        </div>
      </div>
      <Skeleton className="mb-6 h-11 w-full max-w-lg" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Skeleton className="aspect-[3/4] w-full" />
        <Card padding="md" className="flex flex-col gap-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} shape="text" />
          ))}
        </Card>
      </div>
    </Busy>
  );
}

/** Label printing (AD-05): settings column and the sheet preview. */
export function LabelsSkeleton() {
  return (
    <Busy label="labels">
      <Crumb />
      <Header title="Print labels" actions={1} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <Card padding="md" className="flex flex-col gap-4">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} shape="text" lines={2} />
          ))}
        </Card>
        <Skeleton className="aspect-[210/297] w-full max-w-xl" />
      </div>
    </Busy>
  );
}

/** Booking detail (AD-11 detail): header, items and history, actions and payments column. */
export function BookingDetailSkeleton() {
  return (
    <Busy label="booking">
      <Crumb />
      <div className="mb-6 flex flex-col gap-3">
        <Skeleton className="h-10 w-96 max-w-full" />
        <Skeleton shape="text" className="w-72" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col gap-6">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
        <div className="flex flex-col gap-6">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      </div>
    </Busy>
  );
}

/** Invoice preview (AD-11i): title, the paper switch and buttons, then the sheet. */
export function InvoicePreviewSkeleton() {
  return (
    <Busy label="invoice">
      <Crumb />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-10 w-80 max-w-full" />
          <Skeleton shape="text" className="w-64" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-11 w-56" />
          <Skeleton className="h-11 w-24" />
          <Skeleton className="h-11 w-36" />
          <Skeleton className="h-11 w-24" />
        </div>
      </div>
      <div className="rounded-lg border border-line bg-surface-muted p-4 sm:p-6">
        <Skeleton className="mx-auto aspect-[210/297] w-full max-w-[210mm]" />
      </div>
    </Busy>
  );
}

/** Email preview (AD-13): title and actions, template chips, the envelope, two frames. */
export function EmailPreviewSkeleton() {
  return (
    <Busy label="email preview">
      <Crumb />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-10 w-80 max-w-full" />
          <Skeleton shape="text" className="w-96 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-11 w-44" />
          <Skeleton className="h-11 w-36" />
        </div>
      </div>
      <div className="mb-6 flex flex-wrap gap-2">
        {Array.from({ length: 9 }, (_, i) => (
          <Skeleton key={i} className="h-9 w-32 rounded-full" />
        ))}
      </div>
      <Skeleton className="mb-6 h-24 w-full" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_auto]">
        <Skeleton className="h-[40rem] w-full" />
        <Skeleton className="h-[40rem] w-full xl:w-[calc(375px+1.5rem+2px)]" />
      </div>
    </Busy>
  );
}

/** Customer profile (AD-12 detail): header with stats, two columns of cards. */
export function CustomerProfileSkeleton() {
  return (
    <Busy label="customer">
      <Crumb />
      <div className="mb-6 flex flex-col gap-3">
        <Skeleton className="h-10 w-80 max-w-full" />
        <Skeleton shape="text" className="w-64" />
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-20 w-full" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-6">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
        <div className="flex flex-col gap-6">
          <Skeleton className="h-56 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      </div>
    </Busy>
  );
}
