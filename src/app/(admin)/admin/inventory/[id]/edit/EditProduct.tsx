'use client';

import { AlertCircle, PackageX } from 'lucide-react';
import { Breadcrumbs } from '@/components/admin/Breadcrumbs';
import { PageHeader } from '@/components/admin/PageHeader';
import { ProductFormSkeleton } from '@/components/admin/PageSkeletons';
import { ProductForm } from '@/components/inventory/ProductForm';
import { productKey } from '@/components/inventory/keys';
import { Button, ButtonLink } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { useQuery } from '@/hooks/useQuery';
import { api, errorMessage, isApiError } from '@/services';

/** AD-04 edit. Shares the product cache entry with the detail page, so it usually opens instantly. */
export function EditProduct({ id }: { id: string }) {
  const { data, error, reload } = useQuery(productKey(id), () => api.products.get(id));
  const product = data?.product.id === id ? data.product : undefined;

  if (!product && isApiError(error, 'NOT_FOUND')) {
    return <EmptyState icon={<PackageX />} title="This product doesn’t exist" description="It may have been removed, or the link is wrong." action={<ButtonLink href="/admin/inventory" variant="outline" size="sm">Back to inventory</ButtonLink>} />;
  }
  if (!product && error) {
    return <EmptyState tone="error" icon={<AlertCircle />} title="Couldn’t load this product" description={errorMessage(error)} action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>} />;
  }
  if (!product) return <ProductFormSkeleton title="Edit product" />;

  return (
    <>
      <Breadcrumbs items={[{ label: 'Inventory', href: '/admin/inventory' }, { label: product.name, href: `/admin/inventory/${id}` }, { label: 'Edit' }]} />
      <PageHeader title={`Edit ${product.name}`} description="Price, deposit and buffer changes apply to new bookings only. Existing bookings keep what they were booked with." />
      <ProductForm product={product} />
    </>
  );
}
