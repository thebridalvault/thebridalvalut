'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { motion } from 'framer-motion';
import { CircleCheck, KeyRound, Mail, Store, UserRound } from 'lucide-react';
import { AuthCard, linkClass } from '@/components/auth/AuthCard';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { TokenChecking, TokenStatus } from '@/components/auth/TokenStatus';
import { SUCCESS_PAUSE_MS, sleep, useFormAlert } from '@/components/auth/useFormAlert';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { auth, ROLE_HOME } from '@/lib/auth';
import { setupSchema, type SetupInput } from '@/validators/auth';

import type { SetupDevState as DevState } from '../states';

type View = 'checking' | 'form' | 'unavailable' | 'unreachable';

export function SetupForm({ devState }: { devState?: DevState }) {
  const router = useRouter();
  const [view, setView] = useState<View>('checking');
  const [success, setSuccess] = useState(devState === 'success');
  const { alert, setAlert, alertRef, formControls } = useFormAlert();

  const { register, handleSubmit, control, setError, formState } = useForm<SetupInput>({
    resolver: zodResolver(setupSchema),
    defaultValues: { setupToken: '', storeName: '', name: '', email: '', password: '', confirm: '' },
  });
  const { errors, isSubmitting } = formState;
  const password = useWatch({ control, name: 'password' });

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    void auth.getSetupStatus().then((res) => {
      if (!stale) setView(!res.ok ? 'unreachable' : res.data.needsSetup ? 'form' : 'unavailable');
    });
    return () => {
      stale = true;
    };
  }, [attempt]);

  const retry = () => {
    setView('checking');
    setAttempt((a) => a + 1);
  };

  useEffect(() => {
    if (devState === 'token-invalid' && view === 'form') setError('setupToken', { message: 'That setup code isn’t right.' }, { shouldFocus: true });
  }, [devState, view, setError]);

  const onSubmit = handleSubmit(async (values) => {
    setAlert(null);
    const res = await auth.setup(values);
    if (res.ok) {
      setSuccess(true);
      await sleep(SUCCESS_PAUSE_MS);
      router.replace(ROLE_HOME.admin);
      return;
    }
    switch (res.error.code) {
      case 'SETUP_TOKEN_INVALID':
        setError('setupToken', { message: res.error.message }, { shouldFocus: true });
        break;
      case 'SETUP_NOT_AVAILABLE':
        setView('unavailable');
        break;
      default:
        setAlert({ tone: 'error', title: 'Setup didn’t finish', message: res.error.message });
    }
  });

  if (view === 'checking') return <TokenChecking label="Checking whether this store needs setting up" />;
  if (view === 'unreachable') return <TokenStatus purpose="invite" problem="UNREACHABLE" onRetry={retry} />;
  if (view === 'unavailable') {
    // Real API returns 404 here (SETUP_NOT_AVAILABLE). The mock can't 404 a client page, so it explains instead.
    return (
      <AuthCard
        icon={<CircleCheck />}
        title="This store is already set up"
        description="Setup only runs once, before the first admin exists. Ask an admin to invite you instead."
        footer={<Link href="/login" className={linkClass}>Go to sign in</Link>}
      />
    );
  }

  return (
    <AuthCard title="Set up your store" description="Create the store and the first admin account. This only happens once.">
      <motion.form animate={formControls} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {alert && <Alert ref={alertRef} tone={alert.tone} title={alert.title}>{alert.message}</Alert>}

        <FormField label="Setup code" required error={errors.setupToken?.message} hint="From whoever installed The Bridal Vault for you.">
          <Input autoComplete="off" autoCapitalize="off" spellCheck={false} leftIcon={<KeyRound />} className="tracking-wide" {...register('setupToken')} />
        </FormField>
        <FormField label="Store name" required error={errors.storeName?.message} hint="Shown on receipts and the kiosk. You can change it later in settings.">
          <Input autoComplete="organization" leftIcon={<Store />} {...register('storeName')} />
        </FormField>

        <fieldset className="flex flex-col gap-5 border-t border-line pt-5">
          <legend className="pt-1 text-sm font-semibold text-fg">Your admin account</legend>
          <FormField label="Your name" required error={errors.name?.message}>
            <Input autoComplete="name" leftIcon={<UserRound />} {...register('name')} />
          </FormField>
          <FormField label="Email" required error={errors.email?.message}>
            <Input type="email" inputMode="email" autoComplete="username" autoCapitalize="off" leftIcon={<Mail />} {...register('email')} />
          </FormField>
          <FormField label="Password" required error={errors.password?.message}>
            <PasswordInput autoComplete="new-password" aria-describedby="setup-pw-rules" {...register('password')} />
          </FormField>
          <PasswordStrength id="setup-pw-rules" password={password} />
          <FormField label="Confirm password" required error={errors.confirm?.message}>
            <PasswordInput autoComplete="new-password" {...register('confirm')} />
          </FormField>
        </fieldset>

        <Button type="submit" size="lg" fullWidth loading={isSubmitting || devState === 'loading'} loadingText="Creating your store" success={success} successText="Store created">
          Create store and admin
        </Button>
      </motion.form>
    </AuthCard>
  );
}
