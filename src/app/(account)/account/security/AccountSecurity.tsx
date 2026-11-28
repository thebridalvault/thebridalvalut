'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, KeyRound, LaptopMinimal, LogOut } from 'lucide-react';
import { PageHeader } from '@/components/admin/PageHeader';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { useSession } from '@/components/auth/SessionProvider';
import { useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useOnline } from '@/hooks/useOnline';
import { invalidate, useQuery } from '@/hooks/useQuery';
import { ROLE_HOME } from '@/lib/auth';
import { api, errorMessage, isApiError } from '@/services';
import { changePasswordSchema, type ChangePasswordInput } from '@/validators/auth';

/**
 * /account/security (gap G-04): the signed-in person's own password and devices. `first`: a first
 * sign-in on a password someone else set (D-343) sees only the password form, then goes to the app.
 */
export function AccountSecurity({ first }: { first: boolean }) {
  const { session } = useSession();
  // The URL only covers the moment before the session loads; after that the server's flag decides.
  const mustChange = session ? Boolean(session.user.mustChangePassword) : first;
  if (mustChange) {
    return (
      <>
        <PageHeader title="Set a new password" description="One last step before you start." />
        <div className="flex max-w-3xl flex-col gap-6">
          <PasswordCard first />
        </div>
      </>
    );
  }
  return (
    <>
      <PageHeader title="Sign-in and security" description="Your password and the devices signed in as you." />
      <div className="flex max-w-3xl flex-col gap-6">
        <PasswordCard first={false} />
        <DevicesCard />
      </div>
    </>
  );
}

function CardHeading({ icon, title, children }: { icon: React.ReactNode; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-fg">
        <span aria-hidden="true" className="text-fg-subtle [&>svg]:size-5">
          {icon}
        </span>
        {title}
      </h2>
      {children}
    </div>
  );
}

/* ---------- password ---------- */

function PasswordCard({ first }: { first: boolean }) {
  const router = useRouter();
  const { session, refresh } = useSession();
  const { toast } = useToast();
  const online = useOnline();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, control, reset, setError: setFieldError, formState } = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', password: '', confirm: '' },
  });
  const { errors, isSubmitting } = formState;
  const password = useWatch({ control, name: 'password' });

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      await api.account.changePassword(values);
      reset();
      if (first) {
        // The server now has passwordChangedAt, so this account is never asked again.
        toast({ tone: 'success', title: 'Password set', description: 'You’re all set.' });
        // The fresh session's role: the one on screen may not have loaded yet if the form was quick.
        const role = (await refresh())?.user.role ?? session?.user.role;
        // `/` sends a signed-in person to their home if the role is still unknown.
        router.replace(role ? ROLE_HOME[role] : '/');
        return;
      }
      toast({ tone: 'success', title: 'Password changed', description: 'Your other devices were signed out.' });
      void invalidate('account:sessions');
    } catch (e) {
      const issue = isApiError(e, 'VALIDATION_FAILED') ? (e.details?.issues as { path: string[]; message: string }[] | undefined)?.[0] : undefined;
      const field = issue?.path?.[0];
      if (field === 'currentPassword' || field === 'password' || field === 'confirm') setFieldError(field, { message: issue!.message });
      else setError(errorMessage(e));
    }
  });

  return (
    <Card padding="lg">
      <CardHeading icon={<KeyRound />} title="Password" />
      {first &&
        (session?.user.passwordChangeReason === 'breached' ? (
          // D-361: the password was found in a data breach on another site when this person signed in.
          <Alert tone="warning" title="Choose a new password" className="mb-4">
            Your password has appeared in a data breach on another website, so it isn’t safe to keep using. Choose one you don’t use anywhere else.
          </Alert>
        ) : (
          <Alert tone="info" title="Choose your own password" className="mb-4">
            This is your first sign-in, so replace the password you were given. You’ll only be asked once.
          </Alert>
        ))}
      <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
        {error && (
          <Alert tone="error" title="Password not changed">
            {error}
          </Alert>
        )}
        <FormField label={first ? 'Password you signed in with' : 'Current password'} required error={errors.currentPassword?.message}>
          <PasswordInput autoComplete="current-password" {...register('currentPassword')} />
        </FormField>
        <FormField label="New password" required error={errors.password?.message}>
          <PasswordInput autoComplete="new-password" aria-describedby="change-pw-rules" {...register('password')} />
        </FormField>
        <PasswordStrength id="change-pw-rules" password={password} />
        <FormField label="Confirm new password" required error={errors.confirm?.message}>
          <PasswordInput autoComplete="new-password" {...register('confirm')} />
        </FormField>
        {!first && <p className="text-sm text-fg-secondary">Changing it signs you out on every other device.</p>}
        <Button type="submit" variant="dark" className="self-start" loading={isSubmitting} loadingText={first ? 'Saving' : 'Changing'} disabled={!online}>
          {first ? 'Save and continue' : 'Change password'}
        </Button>
      </form>
    </Card>
  );
}

/* ---------- signed-in devices ---------- */

function DevicesCard() {
  const { toast } = useToast();
  const { instant } = useStore();
  const online = useOnline();
  const list = useQuery('account:sessions', () => api.account.sessions());
  const [confirmAll, setConfirmAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const items = list.data?.items;
  const others = items?.filter((s) => !s.current).length ?? 0;

  async function signOutOne(id: string) {
    setError(null);
    try {
      await api.account.revokeSession(id);
      toast({ tone: 'success', title: 'That device is signed out' });
      void invalidate('account:sessions');
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  let body: React.ReactNode;
  if (!items && list.error) {
    body = <EmptyState tone="error" icon={<AlertCircle />} title="Couldn’t load your devices" description={errorMessage(list.error)} action={<Button variant="outline" size="sm" onClick={list.reload}>Try again</Button>} />;
  } else if (!items) {
    body = (
      <div role="status" aria-busy="true" aria-label="Loading devices" className="flex flex-col gap-3">
        {[0, 1].map((i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  } else {
    body = (
      <ul className="flex flex-col divide-y divide-line">
        {items.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="flex min-w-0 flex-col">
              <span className="flex items-center gap-2 font-medium text-fg">
                {s.device}
                {s.current && <Badge size="sm" tone="dark">This device</Badge>}
              </span>
              <span className="text-sm text-fg-secondary">
                Signed in {instant(s.createdAt)} · last active {instant(s.lastSeenAt)}
              </span>
            </span>
            {!s.current && (
              <Button variant="outline" size="sm" leftIcon={<LogOut className="size-4" />} onClick={() => void signOutOne(s.id)} disabled={!online}>
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <Card padding="lg">
      <CardHeading icon={<LaptopMinimal />} title="Signed-in devices">
        {others > 0 && (
          <Button variant="outline" size="sm" leftIcon={<LogOut className="size-4" />} onClick={() => setConfirmAll(true)} disabled={!online}>
            Sign out everywhere else
          </Button>
        )}
      </CardHeading>
      {error && (
        <Alert tone="error" title="Not signed out" className="mb-4">
          {error}
        </Alert>
      )}
      {body}
      {items && others === 0 && <p className="mt-2 text-sm text-fg-secondary">You’re signed in on this device only.</p>}
      <ConfirmDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        title="Sign out everywhere else?"
        description={`${others} other ${others === 1 ? 'device' : 'devices'} will need your password again. This one stays signed in.`}
        confirmLabel="Sign out others"
        confirmVariant="dark"
        onConfirm={async () => {
          const { revoked } = await api.account.revokeOtherSessions();
          toast({ tone: 'success', title: revoked === 1 ? '1 device signed out' : `${revoked} devices signed out` });
          void invalidate('account:sessions');
        }}
      />
    </Card>
  );
}
