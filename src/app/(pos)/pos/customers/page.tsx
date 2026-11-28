import type { Metadata } from 'next';
import CustomersPage from '@/app/(admin)/admin/customers/page';

/* D-212: the customers screen (D-140) under the POS top bar; its links stay in /pos. */
export const metadata: Metadata = { title: 'Customers' };
export default CustomersPage;
