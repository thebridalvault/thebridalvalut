import type { Metadata } from 'next';
import { one, type SearchParams } from '@/lib/search-params';
import { CustomersList } from './CustomersList';

export const metadata: Metadata = { title: 'Customers' };

export default async function CustomersPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const q = one(sp.q) ?? '';
  const filter = one(sp.filter) ?? '';
  return <CustomersList key={`${q}|${filter}`} initialQuery={q} initialFilter={filter} />;
}
