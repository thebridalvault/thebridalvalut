'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Link2Off, RotateCcw, TimerOff, UserCheck, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import type { AuthErrorCode, TokenPurpose } from '@/lib/auth';
import { AuthCard, linkClass } from './AuthCard';

export type TokenProblem = Extract<AuthErrorCode, 'INVITE_EXPIRED' | 'INVITE_USED' | 'INVITE_INVALID'> | 'UNREACHABLE';

const COPY: Record<TokenPurpose, Record<TokenProblem, { title: string; description: string }>> = {
  invite: {
    INVITE_EXPIRED: { title: 'This invite has expired', description: 'Invite links last 72 hours. Ask your admin to send you a new one.' },
    INVITE_USED: { title: 'This invite has already been used', description: 'If you set up your account, sign in. If you didn’t, ask your admin for a new invite.' },
    INVITE_INVALID: { title: 'This link isn’t valid', description: 'Make sure you opened the whole link from your email, or ask your admin to send a new invite.' },
    UNREACHABLE: { title: 'We couldn’t check your invite', description: 'The server didn’t respond. Check the connection and try again.' },
  },
  reset: {
    INVITE_EXPIRED: { title: 'This reset link has expired', description: 'Reset links last 30 minutes. Request a new one and use it straight away.' },
    INVITE_USED: { title: 'This reset link has already been used', description: 'Your password was already changed with it. Sign in, or request a new link if that wasn’t you.' },
    INVITE_INVALID: { title: 'This link isn’t valid', description: 'Make sure you opened the whole link from your email, or request a new one.' },
    UNREACHABLE: { title: 'We couldn’t check your link', description: 'The server didn’t respond. Check the connection and try again.' },
  },
};

const ICON: Record<TokenProblem, ReactNode> = {
  INVITE_EXPIRED: <TimerOff />,
  INVITE_USED: <UserCheck />,
  INVITE_INVALID: <Link2Off />,
  UNREACHABLE: <WifiOff />,
};

/** Expired, used, invalid or unreachable invite/reset link. Always offers a way forward. */
export function TokenStatus({ purpose, problem, onRetry }: { purpose: TokenPurpose; problem: TokenProblem; onRetry?: () => void }) {
  const copy = COPY[purpose][problem];
  return (
    <div role="alert">
      <AuthCard
        icon={ICON[problem]}
        title={copy.title}
        description={copy.description}
        footer={
          <p>
            Already set up?{' '}
            <Link href="/login" className={linkClass}>Sign in</Link>
          </p>
        }
      >
        {problem === 'UNREACHABLE' && onRetry ? (
          <Button variant="dark" leftIcon={<RotateCcw className="size-4" />} onClick={onRetry}>Try again</Button>
        ) : purpose === 'reset' && problem !== 'INVITE_USED' ? (
          <Link href="/forgot-password" className={linkClass}>Request a new reset link</Link>
        ) : null}
      </AuthCard>
    </div>
  );
}

/** While a link is being checked. */
export function TokenChecking({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="flex flex-col gap-5">
      <Skeleton shape="text" lines={2} />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}
