import type { Metadata } from 'next';
import { one, type SearchParams } from '@/lib/search-params';
import { OrdersList } from './OrdersList';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Orders' };

export default async function OrdersPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageAuth('orders:read');
  const sp = await searchParams;
  const q = one(sp.q) ?? '';
  const kind = one(sp.kind) ?? '';
  const status = one(sp.status) ?? '';
  return <OrdersList key={`${q}|${kind}|${status}`} initialQuery={q} initialKind={kind} initialStatus={status} />;
}
