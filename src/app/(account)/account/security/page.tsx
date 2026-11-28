import type { Metadata } from 'next';
import { one, type SearchParams } from '@/lib/search-params';
import { requirePageAuth } from '@/server/page-auth';
import { AccountSecurity } from './AccountSecurity';

export const metadata: Metadata = { title: 'Sign-in and security' };

/* Gap G-04: password and signed-in devices. `?first=1` when a first sign-in was sent here to set its own password (D-343). */
export default async function AccountSecurityPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageAuth('session:self');
  return <AccountSecurity first={one((await searchParams).first) === '1'} />;
}
