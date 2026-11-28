import type { Metadata } from 'next';
import { Suspense } from 'react';
import { InvoicePreviewSkeleton } from '@/components/admin/PageSkeletons';
import { InvoicePreview } from './InvoicePreview';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Invoice' };

export default async function BookingInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageAuth(['bookings:read', 'orders:read']);
  const { id } = await params;
  return (
    <Suspense fallback={<InvoicePreviewSkeleton />}>
      <InvoicePreview key={id} id={id} />
    </Suspense>
  );
}
