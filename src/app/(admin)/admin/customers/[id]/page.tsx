import type { Metadata } from 'next';
import { CustomerProfile } from './CustomerProfile';

export const metadata: Metadata = { title: 'Customer' };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CustomerProfile key={id} id={id} />;
}
