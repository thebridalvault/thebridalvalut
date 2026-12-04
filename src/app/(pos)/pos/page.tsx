import type { Metadata } from 'next';
import { GET as posSettingsGet } from '@/app/api/settings/pos/route';
import { GET as wishlistsGet } from '@/app/api/wishlists/route';
import { QuerySeed } from '@/components/QuerySeed';
import { Register } from '@/components/pos/Register';
import { QUEUE_KEY } from '@/lib/query-keys';
import { requirePageAuth } from '@/server/page-auth';
import { routeJson } from '@/server/page-data';

export const metadata: Metadata = { title: 'Register' };

/** P-01 (with P-03 checkout and P-04 confirmation on the same screen, D-136). */
export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ wishlist?: string | string[] }> }) {
  await requirePageAuth('orders:create');
  const { wishlist } = await searchParams;
  const code = typeof wishlist === 'string' ? wishlist.trim().toUpperCase() : undefined;
  // First reads (QuerySeed, docs/performance): the register's settings and the kiosk-list queue.
  const seeds = { 'pos:settings': routeJson(posSettingsGet, '/api/settings/pos'), [QUEUE_KEY]: routeJson(wishlistsGet, '/api/wishlists?status=open') };
  return (
    <QuerySeed seeds={seeds}>
      {/* The register is a dense work surface with no visible title; screen readers still get one (axe page-has-heading-one). */}
      <h1 className="sr-only">Register</h1>
      <Register wishlistCode={code || undefined} />
    </QuerySeed>
  );
}
