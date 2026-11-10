import type { Metadata } from 'next';
import { devState } from '@/lib/dev-state';
import { ACCEPT_DEV_STATES } from '../../states';
import { AcceptInviteForm } from './AcceptInviteForm';

export const metadata: Metadata = { title: 'Accept your invite', robots: { index: false } };

export default async function AcceptInvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  return <AcceptInviteForm token={token} devState={devState(sp.state, ACCEPT_DEV_STATES)} />;
}
