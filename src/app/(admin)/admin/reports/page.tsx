import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ReportsSkeleton } from '@/components/admin/PageSkeletons';
import { Reports } from './Reports';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Reports' };

/** The period, comparison and tab live in the URL (D-203), read with useSearchParams. */
export default async function ReportsPage() {
  await requirePageAuth('reports:read');
  return (
    <Suspense fallback={<ReportsSkeleton />}>
      <Reports />
    </Suspense>
  );
}
