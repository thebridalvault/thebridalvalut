import type { Metadata } from 'next';
import { one, type SearchParams } from '@/lib/search-params';
import { CustomersList } from './CustomersList';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Customers' };

export default async function CustomersPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageAuth('customers:read');
  const sp = await searchParams;
  const q = one(sp.q) ?? '';
  const filter = one(sp.filter) ?? '';
  return <CustomersList key={`${q}|${filter}`} initialQuery={q} initialFilter={filter} />;
}
