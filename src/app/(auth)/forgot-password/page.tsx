import type { Metadata } from 'next';
import { devState } from '@/lib/dev-state';
import { FORGOT_DEV_STATES } from '../states';
import { ForgotPasswordForm } from './ForgotPasswordForm';

export const metadata: Metadata = { title: 'Reset your password' };

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  return <ForgotPasswordForm devState={devState(sp.state, FORGOT_DEV_STATES)} />;
}
