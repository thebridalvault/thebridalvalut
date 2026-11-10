import type { Metadata } from 'next';
import Link from 'next/link';
import { MailOpen, UserPlus, KeyRound } from 'lucide-react';
import { AuthCard, linkClass } from '@/components/auth/AuthCard';

export const metadata: Metadata = { title: 'How to get access' };

const STEPS = [
  { icon: UserPlus, title: 'Ask your admin to invite you', body: 'They add you in Admin › Staff with your work email.' },
  { icon: MailOpen, title: 'Open the invite email', body: 'The link lasts 72 hours. Choose your name and a password.' },
  { icon: KeyRound, title: 'Sign in', body: 'Staff go straight to the POS; admins to the dashboard.' },
];

/* No public sign-up (api-contract §1, D-02). This route explains how access works instead. */
export default function SignupPage() {
  return (
    <AuthCard
      title="Accounts are by invitation"
      description="There’s no public sign-up. Every account is created by the store’s admin, so only the team can see bookings and customer details."
      footer={
        <div className="flex flex-col gap-2">
          <p>
            Already have an account?{' '}
            <Link href="/login" className={linkClass}>Sign in</Link>
          </p>
          <p>
            Installing The Bridal Vault for a new store? The first admin is created in{' '}
            <Link href="/setup" className={linkClass}>setup</Link> with the setup code.
          </p>
        </div>
      }
    >
      <ol className="flex flex-col gap-4">
        {STEPS.map(({ icon: Icon, title, body }, i) => (
          <li key={title} className="flex items-start gap-3">
            <span aria-hidden="true" className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-muted text-fg">
              <Icon className="size-4" />
            </span>
            <div className="flex flex-col gap-0.5">
              <p className="text-base font-medium text-fg">
                <span className="sr-only">Step {i + 1}: </span>
                {title}
              </p>
              <p className="text-sm text-fg-secondary">{body}</p>
            </div>
          </li>
        ))}
      </ol>
    </AuthCard>
  );
}
