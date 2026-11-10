'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { motion } from 'framer-motion';
import { Mail, UserRound } from 'lucide-react';
import { AuthCard } from '@/components/auth/AuthCard';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { TokenChecking, TokenStatus, type TokenProblem } from '@/components/auth/TokenStatus';
import { SUCCESS_PAUSE_MS, sleep, useFormAlert } from '@/components/auth/useFormAlert';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { auth, ROLE_HOME, type TokenInfo } from '@/lib/auth';
import { acceptInviteSchema, type AcceptInviteInput } from '@/validators/auth';

import type { AcceptDevState as DevState } from '../../states';

type View = { kind: 'checking' } | { kind: 'valid'; info: TokenInfo } | { kind: 'problem'; problem: TokenProblem };

const asProblem = (code: string): TokenProblem =>
  code === 'INVITE_EXPIRED' || code === 'INVITE_USED' || code === 'INVITE_INVALID' ? code : 'UNREACHABLE';

export function AcceptInviteForm({ token, devState }: { token: string; devState?: DevState }) {
  const [view, setView] = useState<View>({ kind: 'checking' });

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    
    let stale = false;
    void auth.getToken(token, 'invite').then((res) => {
      if (!stale) setView(res.ok ? { kind: 'valid', info: res.data } : { kind: 'problem', problem: asProblem(res.error.code) });
    });
    return () => {
      stale = true;
    };
  }, [token, attempt]);

  const retry = () => {
    setView({ kind: 'checking' });
    setAttempt((a) => a + 1);
  };

  if (view.kind === 'checking') return <TokenChecking label="Checking your invite" />;
  if (view.kind === 'problem') return <TokenStatus purpose="invite" problem={view.problem} onRetry={retry} />;
  return <InviteForm token={token} info={view.info} devState={devState} onProblem={(p) => setView({ kind: 'problem', problem: p })} />;
}

function InviteForm({ token, info, devState, onProblem }: { token: string; info: TokenInfo; devState?: DevState; onProblem: (p: TokenProblem) => void }) {
  const router = useRouter();
  const [success, setSuccess] = useState(devState === 'success');
  const { alert, setAlert, alertRef, formControls } = useFormAlert();
  const { register, handleSubmit, control, formState } = useForm<AcceptInviteInput>({
    resolver: zodResolver(acceptInviteSchema),
    defaultValues: { name: info.name, password: '', confirm: '' },
  });
  const { errors, isSubmitting } = formState;
  const password = useWatch({ control, name: 'password' });

  const onSubmit = handleSubmit(async (values) => {
    setAlert(null);
    const res = await auth.acceptInvite(token, values);
    if (res.ok) {
      setSuccess(true);
      await sleep(SUCCESS_PAUSE_MS);
      router.replace(ROLE_HOME[res.data.user.role]);
      return;
    }
    const problem = asProblem(res.error.code);
    if (problem !== 'UNREACHABLE') return onProblem(problem);
    setAlert({ tone: 'error', title: 'We couldn’t finish setting up your account', message: res.error.message });
  });

  return (
    <AuthCard title="Welcome to the team" description="Confirm your name and choose a password to finish setting up your account.">
      <motion.form animate={formControls} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {alert && <Alert ref={alertRef} tone={alert.tone} title={alert.title}>{alert.message}</Alert>}
        <FormField label="Email" hint="Your admin set this. Ask them if it’s wrong.">
          <Input type="email" autoComplete="username" value={info.email} readOnly leftIcon={<Mail />} className="bg-surface-muted" />
        </FormField>
        <FormField label="Your name" required error={errors.name?.message}>
          <Input autoComplete="name" leftIcon={<UserRound />} {...register('name')} />
        </FormField>
        <FormField label="Password" required error={errors.password?.message}>
          <PasswordInput autoComplete="new-password" aria-describedby="invite-pw-rules" {...register('password')} />
        </FormField>
        <PasswordStrength id="invite-pw-rules" password={password} />
        <FormField label="Confirm password" required error={errors.confirm?.message}>
          <PasswordInput autoComplete="new-password" {...register('confirm')} />
        </FormField>
        <Button type="submit" size="lg" fullWidth loading={isSubmitting || devState === 'loading'} loadingText="Setting up" success={success} successText="You’re in">
          Create my account
        </Button>
      </motion.form>
    </AuthCard>
  );
}
