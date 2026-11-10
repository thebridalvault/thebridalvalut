import type { Metadata } from 'next';
import { Register } from '@/components/pos/Register';

export const metadata: Metadata = { title: 'Register' };

/** P-01 (with P-03 checkout and P-04 confirmation on the same screen, D-136). */
export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ wishlist?: string | string[] }> }) {
  const { wishlist } = await searchParams;
  const code = typeof wishlist === 'string' ? wishlist.trim().toUpperCase() : undefined;
  return <Register wishlistCode={code || undefined} />;
}
