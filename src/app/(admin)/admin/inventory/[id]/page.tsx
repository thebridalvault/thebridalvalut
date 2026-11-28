import type { Metadata } from 'next';
import { one, type SearchParams } from '@/lib/search-params';
import { ProductDetail } from './ProductDetail';
import { PRODUCT_TABS, type ProductTab } from './tabs';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Product' };

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await requirePageAuth(['admin:access', 'products:read']);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const tab = one(sp.tab);
  const initialTab: ProductTab = (PRODUCT_TABS as readonly string[]).includes(tab ?? '') ? (tab as ProductTab) : 'overview';
  return <ProductDetail key={id} id={id} initialTab={initialTab} />;
}
