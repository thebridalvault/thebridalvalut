import type { Metadata } from 'next';
import { BookingDetail } from './BookingDetail';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Booking' };

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageAuth('bookings:read');
  const { id } = await params;
  return <BookingDetail key={id} id={id} />;
}
