'use client';

import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Send } from 'lucide-react';
import { CopyLink } from '@/components/admin/CopyLink';
import { useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { RadioGroup } from '@/components/ui/RadioGroup';
import { useOnline } from '@/hooks/useOnline';
import { api, errorMessage, isApiError, type InviteLink } from '@/services';
import { applyFieldErrors } from '@/services/errors';
import { inviteUserSchema, type InviteUserInput } from '@/validators/user';
import { ROLE_OPTIONS } from './roles';
import { WhatsAppInvite } from './WhatsAppInvite';

const EMPTY: InviteUserInput = { name: '', email: '', phone: '', role: 'staff' };

/**
 * Invite staff (POST /api/users). Step two shows the one-time link to share (D-79) and how WhatsApp went (D-320).
 * `initial` fills the form from an access request (D-344).
 */
export function InviteModal({ open, onOpenChange, onInvited, initial }: { open: boolean; onOpenChange: (open: boolean) => void; onInvited: () => void; initial?: { name: string; email: string } }) {
  const [result, setResult] = useState<{ name: string; email: string; phone?: string; invite: InviteLink } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const online = useOnline();
  const { instant } = useStore();
  const { register, handleSubmit, control, reset, setError, setFocus, formState } = useForm<InviteUserInput>({
    resolver: zodResolver(inviteUserSchema),
    defaultValues: { ...EMPTY, ...initial },
  });
  const { errors, isSubmitting } = formState;

  function close(next: boolean) {
    if (isSubmitting) return;
    onOpenChange(next);
    if (!next) {
      reset(EMPTY);
      setResult(null);
      setFormError(null);
    }
  }

  const submit = handleSubmit(async (input) => {
    setFormError(null);
    try {
      const { user, invite } = await api.users.create(input);
      setResult({ name: user.name, email: user.email, phone: user.phone, invite });
      onInvited();
    } catch (e) {
      if (isApiError(e, 'DUPLICATE_EMAIL')) {
        setError('email', { message: e.message });
        setFocus('email');
      } else if (!applyFieldErrors(e, setError, ['name', 'email', 'phone', 'role'])) setFormError(errorMessage(e));
    }
  });

  return (
    <Modal
      open={open}
      onOpenChange={close}
      title={result ? `Invite ready for ${result.name}` : 'Invite staff'}
      description={result ? undefined : 'They’ll get a link to set their own password, by email and on WhatsApp.'}
      dismissible={!isSubmitting}
      footer={
        result ? (
          <>
            <Button
              variant="ghost"
              onClick={() => {
                reset(EMPTY);
                setResult(null);
              }}
            >
              Invite someone else
            </Button>
            <Button onClick={() => close(false)}>Done</Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => close(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" form="invite-form" leftIcon={<Send className="size-4" />} loading={isSubmitting} loadingText="Sending" disabled={!online} disabledReason="You’re offline.">
              Send invite
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="flex flex-col gap-4">
          <p>
            We’ve emailed the link to <span className="font-medium text-fg">{result.email}</span>.
          </p>
          <WhatsAppInvite name={result.name} phone={result.phone} link={result.invite} />
          <CopyLink label="Invite link" url={result.invite.url} />
          <p className="text-sm text-fg-subtle">Expires {instant(result.invite.expiresAt)}. You can resend it from the staff list.</p>
        </div>
      ) : (
        <form id="invite-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
          {formError && <Alert tone="error">{formError}</Alert>}
          <FormField label="Name" error={errors.name?.message} required>
            <Input autoComplete="off" {...register('name')} />
          </FormField>
          <FormField label="Email" error={errors.email?.message} required hint="They sign in with this address.">
            <Input type="email" autoComplete="off" inputMode="email" {...register('email')} />
          </FormField>
          <FormField label="Mobile number" error={errors.phone?.message} required hint="With the country code, like +91 98201 23456. We send the invite here on WhatsApp.">
            <Input type="tel" autoComplete="off" inputMode="tel" {...register('phone')} />
          </FormField>
          <Controller
            control={control}
            name="role"
            render={({ field }) => <RadioGroup legend="Role" options={ROLE_OPTIONS} value={field.value} onValueChange={field.onChange} name="invite-role" />}
          />
        </form>
      )}
    </Modal>
  );
}
