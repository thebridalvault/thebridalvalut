import type { Metadata } from 'next';
import { GET as categoriesGet } from '@/app/api/categories/route';
import { GET as facetsGet } from '@/app/api/products/facets/route';
import { GET as productsGet } from '@/app/api/products/route';
import { QuerySeed, type Seeds } from '@/components/QuerySeed';
import { LIST_PAGE_SIZE, pagedKey } from '@/lib/query-keys';
import { one, type SearchParams } from '@/lib/search-params';
import { InventoryList } from './InventoryList';
import { requirePageAuth } from '@/server/page-auth';
import { routeJson } from '@/server/page-data';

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
  // First reads (QuerySeed, docs/performance); the unfiltered list only, whose key is the one the screen builds.
  const seeds: Seeds = {
    categories: routeJson(categoriesGet, '/api/categories'),
    'products-facets': routeJson(facetsGet, '/api/products/facets'),
  };
  if (Object.values(initial).every((v) => !v)) seeds[pagedKey('products', {}, 1, LIST_PAGE_SIZE.products)] = routeJson(productsGet, `/api/products?page=1&pageSize=${LIST_PAGE_SIZE.products}`);
  // key: a new ?q= from global search starts a fresh list. The list keeps the URL in step itself (replaceState).
  return (
    <QuerySeed seeds={seeds}>
      <InventoryList key={JSON.stringify(initial)} initial={initial} />
    </QuerySeed>
  );
}
