import type { Metadata } from 'next';
import { devState } from '@/lib/dev-state';
import { SETUP_DEV_STATES } from '../states';
import { SetupForm } from './SetupForm';

export const metadata: Metadata = { title: 'Set up your store', robots: { index: false } };

export default async function SetupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  return <SetupForm devState={devState(sp.state, SETUP_DEV_STATES)} />;
}
