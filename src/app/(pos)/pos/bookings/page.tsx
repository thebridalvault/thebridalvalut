import type { Metadata } from 'next';
import BookingsPage from '@/app/(admin)/admin/bookings/page';

/* D-212: the bookings screen (D-140) under the POS top bar; its links stay in /pos. */
export const metadata: Metadata = { title: 'Bookings' };
export default BookingsPage;
