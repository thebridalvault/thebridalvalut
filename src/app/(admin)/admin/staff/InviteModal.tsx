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
import { inviteUserSchema, type InviteUserInput } from '@/validators/user';
import { ROLE_OPTIONS } from './roles';


const EMPTY: InviteUserInput = { name: '', email: '', role: 'staff' };

/** Invite staff (POST /api/users). Step two shows the one-time link to share (D-79). */
export function InviteModal({ open, onOpenChange, onInvited }: { open: boolean; onOpenChange: (open: boolean) => void; onInvited: () => void }) {
  const [result, setResult] = useState<{ name: string; email: string; invite: InviteLink } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const online = useOnline();
  const { instant } = useStore();
  const { register, handleSubmit, control, reset, setError, setFocus, formState } = useForm<InviteUserInput>({
    resolver: zodResolver(inviteUserSchema),
    defaultValues: EMPTY,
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
      setResult({ name: user.name, email: user.email, invite });
      onInvited();
    } catch (e) {
      if (isApiError(e, 'DUPLICATE_EMAIL')) {
        setError('email', { message: e.message });
        setFocus('email');
      } else setFormError(errorMessage(e));
    }
  });

  return (
    <Modal
      open={open}
      onOpenChange={close}
      title={result ? `Invite ready for ${result.name}` : 'Invite staff'}
      description={result ? undefined : 'They’ll get an email with a link to set their own password.'}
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
            We’ve emailed the link to <span className="font-medium text-fg">{result.email}</span>. You can also send it yourself, for example on WhatsApp.
          </p>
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
