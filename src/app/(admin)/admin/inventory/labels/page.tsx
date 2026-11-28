import type { Metadata } from 'next';
import { one, type SearchParams } from '@/lib/search-params';
import { Labels } from './Labels';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Print labels' };

/** AD-05. `?ids=` comes from the inventory selection, a product's Print label, or a shared link. */
export default async function LabelsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageAuth(['admin:access', 'products:read']);
  const ids = (one((await searchParams).ids) ?? '').split(',').filter((id) => /^[a-f0-9]{24}$/.test(id));
  return <Labels initialIds={[...new Set(ids)]} />;
}
