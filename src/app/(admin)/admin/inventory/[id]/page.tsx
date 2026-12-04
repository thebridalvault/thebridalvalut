import type { Metadata } from 'next';
import { GET as categoriesGet } from '@/app/api/categories/route';
import { GET as availabilityGet } from '@/app/api/products/[id]/availability/route';
import { GET as productGet } from '@/app/api/products/[id]/route';
import { GET as settingsGet } from '@/app/api/settings/route';
import { QuerySeed } from '@/components/QuerySeed';
import { timelineRange } from '@/lib/availability-timeline';
import { availabilityKey, productKey } from '@/lib/query-keys';
import { one, type SearchParams } from '@/lib/search-params';
import { ProductDetail } from './ProductDetail';
import { PRODUCT_TABS, type ProductTab } from './tabs';
import { requirePageAuth } from '@/server/page-auth';
import { routeJson } from '@/server/page-data';
import { storeToday } from '@/server/product-availability';

export const metadata: Metadata = { title: 'Product' };

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await requirePageAuth(['admin:access', 'products:read']);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const tab = one(sp.tab);
  const initialTab: ProductTab = (PRODUCT_TABS as readonly string[]).includes(tab ?? '') ? (tab as ProductTab) : 'overview';
  // First reads (QuerySeed, docs/performance), including the availability "Right now" reads for today in the store's timezone.
  const range = storeToday().then(timelineRange);
  const seeds = {
    [productKey(id)]: routeJson(productGet, `/api/products/${encodeURIComponent(id)}`, { id }),
    settings: routeJson(settingsGet, '/api/settings'),
    categories: routeJson(categoriesGet, '/api/categories'),
  };
  const { from, to } = await range;
  const availability = { [availabilityKey(id, from, to)]: routeJson(availabilityGet, `/api/products/${encodeURIComponent(id)}/availability?from=${from}&to=${to}`, { id }) };
  return (
    <QuerySeed seeds={{ ...seeds, ...availability }}>
      <ProductDetail key={id} id={id} initialTab={initialTab} />
    </QuerySeed>
  );
}
