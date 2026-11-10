import type { Metadata } from 'next';
import { devState } from '@/lib/dev-state';
import { RESET_DEV_STATES } from '../../states';
import { ResetPasswordForm } from './ResetPasswordForm';

export const metadata: Metadata = { title: 'Choose a new password', robots: { index: false } };

export default async function ResetPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  return <ResetPasswordForm token={token} devState={devState(sp.state, RESET_DEV_STATES)} />;
}
