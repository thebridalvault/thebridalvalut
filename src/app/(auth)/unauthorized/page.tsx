import type { Metadata } from 'next';
import { Unauthorized } from './Unauthorized';

export const metadata: Metadata = { title: 'No access' };

export default async function UnauthorizedPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const from = Array.isArray(sp.from) ? sp.from[0] : sp.from;
  return <Unauthorized from={from} />;
}
