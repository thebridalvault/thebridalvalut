import type { Metadata } from 'next';
import { Register } from '@/components/pos/Register';
import { requirePageAuth } from '@/server/page-auth';

export const metadata: Metadata = { title: 'Register' };

/** P-01 (with P-03 checkout and P-04 confirmation on the same screen, D-136). */
export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ wishlist?: string | string[] }> }) {
  await requirePageAuth('orders:create');
  const { wishlist } = await searchParams;
  const code = typeof wishlist === 'string' ? wishlist.trim().toUpperCase() : undefined;
  return (
    <>
      {/* The register is a dense work surface with no visible title; screen readers still get one (axe page-has-heading-one). */}
      <h1 className="sr-only">Register</h1>
      <Register wishlistCode={code || undefined} />
    </>
  );
}
