'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { motion } from 'framer-motion';
import { ArrowLeft, Mail, MailCheck, Send } from 'lucide-react';
import { AuthCard, linkClass } from '@/components/auth/AuthCard';
import { useFormAlert } from '@/components/auth/useFormAlert';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { formatCountdown, useCountdown, type Lock } from '@/hooks/useCountdown';
import { auth, AUTH_MODE } from '@/lib/auth';
import { mockControls } from '@/lib/auth/mock';
import { forgotPasswordSchema, type ForgotPasswordInput } from '@/validators/auth';

import type { ForgotDevState as DevState } from '../states';

const BACK = (
  <Link href="/login" className={`${linkClass} inline-flex items-center gap-1.5`}>
    <ArrowLeft className="size-4" aria-hidden="true" />
    Back to sign in
  </Link>
);

export function ForgotPasswordForm({ devState }: { devState?: DevState }) {
  const [sentTo, setSentTo] = useState<string | null>(devState === 'sent' ? 'you@example.com' : null);
  const [lock, setLock] = useState<Lock | null>(devState === 'locked' ? { seconds: 600 } : null);
  const secondsLeft = useCountdown(lock);
  const { alert, setAlert, alertRef, formControls } = useFormAlert();
  const { register, handleSubmit, formState } = useForm<ForgotPasswordInput>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '' } });
  const { errors, isSubmitting } = formState;
  const [resending, setResending] = useState(false);

  async function send(values: ForgotPasswordInput) {
    setAlert(null);
    const res = await auth.requestReset(values);
    if (res.ok) return setSentTo(values.email);
    if (res.error.code === 'RATE_LIMITED') return setLock({ seconds: res.error.retryAfterSec ?? 600 });
    setAlert({ tone: 'error', title: 'We couldn’t send the link', message: res.error.message });
  }

  if (sentTo) {
    // Same message whether or not the account exists (no enumeration).
    const devLink = process.env.NODE_ENV !== 'production' && AUTH_MODE === 'mock' ? mockControls.lastResetLink() : null;
    return (
      <AuthCard icon={<MailCheck />} title="Check your email" description={`If ${sentTo} belongs to an active account, we’ve sent a link to reset the password. It works once and expires in 1 hour.`} footer={BACK}>
        <div className="flex flex-col gap-4">
          {secondsLeft > 0 && (
            <Alert tone="warning" title="Please wait before trying again">
              You can request another link in <span className="tabular font-semibold">{formatCountdown(secondsLeft)}</span>.
            </Alert>
          )}
          {alert && <Alert ref={alertRef} tone={alert.tone} title={alert.title}>{alert.message}</Alert>}
          <p className="text-sm text-fg-secondary">Nothing after a few minutes? Check your spam folder, or ask your admin to send you a reset link.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              loading={resending}
              loadingText="Sending"
              disabled={secondsLeft > 0}
              disabledReason="Wait for the timer"
              onClick={async () => {
                setResending(true);
                await send({ email: sentTo });
                setResending(false);
              }}
            >
              Send again
            </Button>
            <Button variant="ghost" onClick={() => setSentTo(null)}>Use a different email</Button>
          </div>
          {devLink && (
            <p className="rounded-md border border-dashed border-line-strong p-3 text-sm text-fg-secondary">
              Dev mock: the “email” contains <Link href={devLink} className={linkClass}>{devLink}</Link>
            </p>
          )}
        </div>
      </AuthCard>
    );
  }

  const locked = secondsLeft > 0;
  return (
    <AuthCard title="Reset your password" description="Enter the email you sign in with. We’ll send you a link to choose a new password." footer={BACK}>
      <motion.form animate={formControls} onSubmit={handleSubmit(send)} noValidate className="flex flex-col gap-5">
        {locked && (
          <Alert tone="warning" title="Too many requests">
            For your security, wait <span className="tabular font-semibold">{formatCountdown(secondsLeft)}</span> before asking for another link.
          </Alert>
        )}
        {alert && <Alert ref={alertRef} tone={alert.tone} title={alert.title}>{alert.message}</Alert>}
        <FormField label="Email" error={errors.email?.message}>
          <Input type="email" inputMode="email" autoComplete="username" autoCapitalize="off" leftIcon={<Mail />} {...register('email')} />
        </FormField>
        <Button
          type="submit"
          size="lg"
          fullWidth
          leftIcon={<Send className="size-4" />}
          loading={isSubmitting || devState === 'loading'}
          loadingText="Sending link"
          disabled={locked}
          disabledReason={locked ? `Try again in ${formatCountdown(secondsLeft)}` : undefined}
        >
          Send reset link
        </Button>
      </motion.form>
    </AuthCard>
  );
}
