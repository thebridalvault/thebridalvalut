import type { Metadata } from 'next';
import { devState } from '@/lib/dev-state';
import { LOGIN_DEV_STATES, LOGIN_REASONS, type LoginReason } from '../states';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Sign in' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const reason = LOGIN_REASONS.includes(one(sp.reason) as LoginReason) ? (one(sp.reason) as LoginReason) : undefined;
  return <LoginForm next={one(sp.next)} reason={reason} email={one(sp.email)} devState={devState(sp.state, LOGIN_DEV_STATES)} />;
}
