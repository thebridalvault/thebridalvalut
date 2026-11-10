'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { motion } from 'framer-motion';
import { LogIn, Mail, ShieldCheck, UserRound } from 'lucide-react';
import { AuthCard, linkClass } from '@/components/auth/AuthCard';
import { SUCCESS_PAUSE_MS, sleep, useFormAlert, type FormAlertState } from '@/components/auth/useFormAlert';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { formatCountdown, useCountdown, type Lock } from '@/hooks/useCountdown';
import { auth, AUTH_MODE, postLoginPath } from '@/lib/auth';
import { MOCK_PASSWORD } from '@/lib/auth/mock';
import { loginSchema, type LoginInput } from '@/validators/auth';

import type { LoginDevState as DevState, LoginReason } from '../states';

const REASON_BANNER: Record<LoginReason, FormAlertState> = {
  'session-expired': { tone: 'info', title: 'Your session ended', message: 'Sign in again to carry on where you left off.' },
  'signed-out': { tone: 'success', title: 'You’ve signed out' },
  'password-reset': { tone: 'success', title: 'Password updated', message: 'Sign in with your new password.' },
};

/* Never says which of email or password was wrong (no account enumeration). */
const GENERIC_ERROR: FormAlertState = { tone: 'error', title: 'We couldn’t sign you in', message: 'Check your email and password and try again.' };
const NETWORK_ERROR: FormAlertState = { tone: 'error', title: 'No connection', message: 'We couldn’t reach the server. Check the connection and try again.' };

/** Fallback when the server omits retryAfterSec. */
const LOCK_DEMO_SEC = 300;

/* Dev only: one-click fill for the mock seed accounts. Never rendered in production. */
const SHOW_DEMO = process.env.NODE_ENV !== 'production' && AUTH_MODE === 'mock';
const DEMO_ACCOUNTS = [
  { role: 'Admin', email: 'owner@bridalvault.test', icon: ShieldCheck },
  { role: 'Staff', email: 'staff@bridalvault.test', icon: UserRound },
] as const;

export function LoginForm({ next, reason, email, devState }: { next?: string; reason?: LoginReason; email?: string; devState?: DevState }) {
  const router = useRouter();
  const initialAlert = devState === 'error' ? GENERIC_ERROR : devState === 'network' ? NETWORK_ERROR : reason ? REASON_BANNER[reason] : null;
  const { alert, setAlert, alertRef, formControls } = useFormAlert(initialAlert);
  const [lock, setLock] = useState<Lock | null>(devState === 'locked' ? { seconds: LOCK_DEMO_SEC } : null);
  const [success, setSuccess] = useState(devState === 'success');
  const secondsLeft = useCountdown(lock);
  const locked = secondsLeft > 0;

  const submitRef = useRef<HTMLButtonElement>(null);
  const { register, handleSubmit, resetField, setValue, clearErrors, formState } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: email ?? '', password: '' },
  });
  const { errors, isSubmitting } = formState;

  const onSubmit = handleSubmit(async (values) => {
    setAlert(null);
    const res = await auth.signIn(values);
    if (res.ok) {
      setSuccess(true);
      await sleep(SUCCESS_PAUSE_MS);
      router.replace(postLoginPath(res.data.user.role, next));
      return;
    }
    resetField('password');
    switch (res.error.code) {
      case 'RATE_LIMITED':
        setLock({ seconds: res.error.retryAfterSec ?? LOCK_DEMO_SEC });
        break;
      case 'NETWORK':
        setAlert(NETWORK_ERROR);
        break;
      case 'INVALID_CREDENTIALS':
      case 'VALIDATION_FAILED':
        setAlert(GENERIC_ERROR);
        break;
      default:
        setAlert({ tone: 'error', title: 'Something went wrong', message: res.error.message });
    }
  });

  return (
    <AuthCard
      title="Sign in"
      description="Welcome back. Use the email your admin invited."
      footer={
        <p>
          New to the team?{' '}
          <Link href="/signup" className={linkClass}>
            How to get access
          </Link>
        </p>
      }
    >
      <motion.form animate={formControls} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {locked ? (
          <Alert ref={alertRef} tone="warning" title="Sign-in paused">
            Too many attempts. For your security, try again in{' '}
            <span className="tabular font-semibold" aria-hidden="true">{formatCountdown(secondsLeft)}</span>
            <span className="sr-only">{Math.ceil(secondsLeft / 60)} minutes</span>, or{' '}
            <Link href="/forgot-password" className={linkClass}>reset your password</Link>.
          </Alert>
        ) : (
          alert && (
            <div id="login-alert">
              <Alert ref={alertRef} tone={alert.tone} title={alert.title}>{alert.message}</Alert>
            </div>
          )
        )}

        <FormField label="Email" error={errors.email?.message}>
          <Input type="email" inputMode="email" autoComplete="username" autoCapitalize="off" leftIcon={<Mail />} {...register('email')} />
        </FormField>

        <div className="flex flex-col gap-2">
          <FormField label="Password" error={errors.password?.message}>
            <PasswordInput autoComplete="current-password" {...register('password')} />
          </FormField>
          <Link href="/forgot-password" className={`${linkClass} self-end text-sm`}>
            Forgot password?
          </Link>
        </div>

        <Button
          ref={submitRef}
          type="submit"
          size="lg"
          fullWidth
          leftIcon={<LogIn className="size-4" />}
          loading={isSubmitting || devState === 'loading'}
          loadingText="Signing in"
          success={success}
          successText="Signed in"
          disabled={locked}
          disabledReason={locked ? `Try again in ${formatCountdown(secondsLeft)}` : undefined}
        >
          Sign in
        </Button>

        {SHOW_DEMO && (
          <div className="flex flex-col gap-3 rounded-md border border-dashed border-line-strong p-4">
            <p className="text-xs font-medium uppercase tracking-eyebrow text-fg-subtle">Dev only · demo accounts</p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map(({ role, email: demoEmail, icon: Icon }) => (
                <Button
                  key={role}
                  variant="outline"
                  leftIcon={<Icon className="size-4" />}
                  onClick={() => {
                    setValue('email', demoEmail);
                    setValue('password', MOCK_PASSWORD);
                    clearErrors();
                    setAlert(null);
                    submitRef.current?.focus();
                  }}
                >
                  {role}
                </Button>
              ))}
            </div>
          </div>
        )}
      </motion.form>
    </AuthCard>
  );
}
