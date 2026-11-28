'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { motion } from 'framer-motion';
import { ArrowLeft, Mail, MailCheck, MailOpen, Send, UserRound } from 'lucide-react';
import { AuthCard, linkClass } from '@/components/auth/AuthCard';
import { useFormAlert } from '@/components/auth/useFormAlert';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { auth } from '@/lib/auth';
import { accessRequestSchema, type AccessRequestInput } from '@/validators/auth';

const FOOTER = (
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
);

const NEXT_STEPS = [
  { icon: MailCheck, title: 'Your admin gets the request', body: 'Every admin of the store is emailed your name and note.' },
  { icon: MailOpen, title: 'They send you an invite', body: 'The invite link lasts 72 hours. Choose your name and a password.' },
  { icon: UserRound, title: 'Sign in', body: 'Staff go straight to the POS; admins to the dashboard.' },
];

/* A-06 (D-344): no public sign-up (D-02), but someone new can ask the admins for an invite. */
export function RequestAccessForm() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { alert, setAlert, alertRef, formControls } = useFormAlert();
  const { register, handleSubmit, formState } = useForm<AccessRequestInput>({ resolver: zodResolver(accessRequestSchema), defaultValues: { name: '', email: '', message: '' } });
  const { errors, isSubmitting } = formState;

  const onSubmit = handleSubmit(async (values) => {
    setAlert(null);
    const res = await auth.requestAccess(values);
    if (res.ok) return setSentTo(values.email);
    switch (res.error.code) {
      case 'RATE_LIMITED':
        return setAlert({ tone: 'warning', title: 'Request already sent', message: 'You’ve asked recently. Give your admin a little time, or ask them in person.' });
      case 'NETWORK':
        return setAlert({ tone: 'error', title: 'No connection', message: 'We couldn’t reach the server. Check the connection and try again.' });
      default:
        return setAlert({ tone: 'error', title: 'We couldn’t send the request', message: res.error.message });
    }
  });

  if (sentTo) {
    // Same message whether or not the email already has an account (no enumeration).
    return (
      <AuthCard
        icon={<MailCheck />}
        title="Request sent"
        description={`If ${sentTo} isn’t on the team yet, the store’s admins now have your request. When they invite you, the email goes to that address.`}
        footer={
          <Link href="/login" className={`${linkClass} inline-flex items-center gap-1.5`}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to sign in
          </Link>
        }
      >
        <ol className="flex flex-col gap-4">
          {NEXT_STEPS.map(({ icon: Icon, title, body }, i) => (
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

  return (
    <AuthCard
      title="Request access"
      description="Accounts are by invitation, so only the team can see bookings and customer details. Tell us who you are and the store’s admins will get your request."
      footer={FOOTER}
    >
      <motion.form animate={formControls} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {alert && <Alert ref={alertRef} tone={alert.tone} title={alert.title}>{alert.message}</Alert>}
        <FormField label="Your name" error={errors.name?.message}>
          <Input autoComplete="name" leftIcon={<UserRound />} {...register('name')} />
        </FormField>
        <FormField label="Email" hint="Your invite will be sent here." error={errors.email?.message}>
          <Input type="email" inputMode="email" autoComplete="email" autoCapitalize="off" leftIcon={<Mail />} {...register('email')} />
        </FormField>
        <FormField label="Note for the admin" hint="Optional. For example, your role or who asked you to join." error={errors.message?.message}>
          <Textarea rows={3} maxLength={500} {...register('message')} />
        </FormField>
        <Button type="submit" size="lg" fullWidth leftIcon={<Send className="size-4" />} loading={isSubmitting} loadingText="Sending request">
          Send request
        </Button>
      </motion.form>
    </AuthCard>
  );
}
