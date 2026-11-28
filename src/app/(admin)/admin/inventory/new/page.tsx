import type { Metadata } from 'next';
import { Breadcrumbs } from '@/components/admin/Breadcrumbs';
import { PageHeader } from '@/components/admin/PageHeader';
import { ProductForm } from '@/components/inventory/ProductForm';
import { one, type SearchParams } from '@/lib/search-params';
import { BARCODE_PATTERN } from '@/validators/product';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'New product' };

/** AD-03. `?barcode=` prefills the tag's code when coming from an unknown POS scan (E10). */
export default async function NewProductPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageAuth('products:write');
  const barcode = one((await searchParams).barcode)?.trim().toUpperCase();
  return (
    <>
      <Breadcrumbs items={[{ label: 'Inventory', href: '/admin/inventory' }, { label: 'New product' }]} />
      <PageHeader title="New product" description="Fields marked * are required. Everything else can be added later." />
      <ProductForm initialBarcode={barcode && BARCODE_PATTERN.test(barcode) ? barcode : undefined} />
    </>
  );
}
