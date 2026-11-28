import type { Metadata } from 'next';
import { EditProduct } from './EditProduct';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Edit product' };

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageAuth('products:write');
  const { id } = await params;
  return <EditProduct id={id} />;
}
