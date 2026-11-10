'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { motion } from 'framer-motion';
import { LogIn, Mail, ShieldCheck } from 'lucide-react';
import { AuthCard } from '@/components/auth/AuthCard';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { TokenChecking, TokenStatus, type TokenProblem } from '@/components/auth/TokenStatus';
import { SUCCESS_PAUSE_MS, sleep, useFormAlert } from '@/components/auth/useFormAlert';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { auth, type TokenInfo } from '@/lib/auth';
import { resetPasswordSchema, type ResetPasswordInput } from '@/validators/auth';

import type { ResetDevState as DevState } from '../../states';

type View = { kind: 'checking' } | { kind: 'valid'; info: TokenInfo } | { kind: 'problem'; problem: TokenProblem } | { kind: 'done'; email: string };

const asProblem = (code: string): TokenProblem =>
  code === 'INVITE_EXPIRED' || code === 'INVITE_USED' || code === 'INVITE_INVALID' ? code : 'UNREACHABLE';

export function ResetPasswordForm({ token, devState }: { token: string; devState?: DevState }) {
  const router = useRouter();
  const [view, setView] = useState<View>(devState === 'success' ? { kind: 'done', email: 'staff@bridalvault.test' } : { kind: 'checking' });

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (devState === 'success') return;
    let stale = false;
    void auth.getToken(token, 'reset').then((res) => {
      if (!stale) setView(res.ok ? { kind: 'valid', info: res.data } : { kind: 'problem', problem: asProblem(res.error.code) });
    });
    return () => {
      stale = true;
    };
  }, [token, attempt, devState]);

  const retry = () => {
    setView({ kind: 'checking' });
    setAttempt((a) => a + 1);
  };

  if (view.kind === 'checking') return <TokenChecking label="Checking your reset link" />;
  if (view.kind === 'problem') return <TokenStatus purpose="reset" problem={view.problem} onRetry={retry} />;
  if (view.kind === 'done') {
    const loginHref = `/login?reason=password-reset&email=${encodeURIComponent(view.email)}`;
    return (
      <div role="status">
        <AuthCard icon={<ShieldCheck />} title="Password updated" description="Your new password is set and the reset link no longer works. Sign in to carry on.">
          <Button size="lg" fullWidth leftIcon={<LogIn className="size-4" />} onClick={() => router.push(loginHref)}>
            Sign in
          </Button>
        </AuthCard>
      </div>
    );
  }
  return <NewPasswordForm token={token} info={view.info} devState={devState} onDone={(email) => setView({ kind: 'done', email })} onProblem={(p) => setView({ kind: 'problem', problem: p })} />;
}

function NewPasswordForm({ token, info, devState, onDone, onProblem }: { token: string; info: TokenInfo; devState?: DevState; onDone: (email: string) => void; onProblem: (p: TokenProblem) => void }) {
  const [success, setSuccess] = useState(false);
  const { alert, setAlert, alertRef, formControls } = useFormAlert();
  const { register, handleSubmit, control, formState } = useForm<ResetPasswordInput>({ resolver: zodResolver(resetPasswordSchema), defaultValues: { password: '', confirm: '' } });
  const { errors, isSubmitting } = formState;
  const password = useWatch({ control, name: 'password' });

  const onSubmit = handleSubmit(async (values) => {
    setAlert(null);
    const res = await auth.resetPassword(token, values);
    if (res.ok) {
      setSuccess(true);
      await sleep(SUCCESS_PAUSE_MS);
      return onDone(res.data.email);
    }
    const problem = asProblem(res.error.code);
    if (problem !== 'UNREACHABLE') return onProblem(problem);
    setAlert({ tone: 'error', title: 'We couldn’t update your password', message: res.error.message });
  });

  return (
    <AuthCard title="Choose a new password" description={`For ${info.name}. Pick something you haven’t used here before.`}>
      <motion.form animate={formControls} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {alert && <Alert ref={alertRef} tone={alert.tone} title={alert.title}>{alert.message}</Alert>}
        <FormField label="Email">
          <Input type="email" autoComplete="username" value={info.email} readOnly leftIcon={<Mail />} className="bg-surface-muted" />
        </FormField>
        <FormField label="New password" required error={errors.password?.message}>
          <PasswordInput autoComplete="new-password" aria-describedby="reset-pw-rules" {...register('password')} />
        </FormField>
        <PasswordStrength id="reset-pw-rules" password={password} />
        <FormField label="Confirm new password" required error={errors.confirm?.message}>
          <PasswordInput autoComplete="new-password" {...register('confirm')} />
        </FormField>
        <Button type="submit" size="lg" fullWidth loading={isSubmitting || devState === 'loading'} loadingText="Updating" success={success} successText="Updated">
          Update password
        </Button>
      </motion.form>
    </AuthCard>
  );
}
