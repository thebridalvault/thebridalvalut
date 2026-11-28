import type { Metadata } from 'next';
import { one, type SearchParams } from '@/lib/search-params';
import { InventoryList } from './InventoryList';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Inventory' };

export default async function InventoryPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageAuth(['admin:access', 'products:read']);
  const sp = await searchParams;
  const initial = {
    q: one(sp.q) ?? '',
    category: one(sp.category) ?? '',
    mode: one(sp.mode) ?? '',
    status: one(sp.status) ?? '',
    size: one(sp.size) ?? '',
    colour: one(sp.colour) ?? '',
    from: one(sp.from) ?? '',
    to: one(sp.to) ?? '',
  };
  // key: a new ?q= from global search starts a fresh list. The list keeps the URL in step itself (replaceState).
  return <InventoryList key={JSON.stringify(initial)} initial={initial} />;
}
