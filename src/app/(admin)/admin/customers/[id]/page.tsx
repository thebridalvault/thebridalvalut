import type { Metadata } from 'next';
import { CustomerProfile } from './CustomerProfile';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Customer' };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageAuth('customers:read');
  const { id } = await params;
  return <CustomerProfile key={id} id={id} />;
}
