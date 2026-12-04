import type { Metadata } from 'next';
import { GET as duplicatesGet } from '@/app/api/customers/[id]/duplicates/route';
import { GET as customerGet } from '@/app/api/customers/[id]/route';
import { QuerySeed } from '@/components/QuerySeed';
import { customerDuplicatesKey, customerKey } from '@/lib/query-keys';
import { CustomerProfile } from './CustomerProfile';
import { requirePageAuth } from '@/server/page-auth';
import { routeJson } from '@/server/page-data';

export const metadata: Metadata = { title: 'Customer' };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageAuth('customers:read');
  const { id } = await params;
  // First reads (QuerySeed, docs/performance): the profile, and the duplicates card beside it.
  const seeds = {
    [customerKey(id)]: routeJson(customerGet, `/api/customers/${encodeURIComponent(id)}`, { id }),
    [customerDuplicatesKey(id)]: routeJson(duplicatesGet, `/api/customers/${encodeURIComponent(id)}/duplicates`, { id }),
  };
  return (
    <QuerySeed seeds={seeds}>
      <CustomerProfile key={id} id={id} />
    </QuerySeed>
  );
}
