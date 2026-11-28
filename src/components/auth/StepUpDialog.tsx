'use client';

import { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Modal } from '@/components/ui/Modal';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { api, errorMessage } from '@/services';
import { setStepUpHandler } from '@/services/http';

/**
 * Gap G-03: "Confirm it's you" before a sensitive action (refunds, role changes, settings…).
 * Mounted once per shell. When a request answers 401 STEP_UP_REQUIRED, http.ts calls the handler
 * registered here; this asks for the password, and on success the original request is sent again
 * unchanged. Requests that need it at
 * the same time share one prompt.
 */
export function StepUpDialog() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ promise: Promise<boolean>; resolve: (ok: boolean) => void } | null>(null);

  useEffect(
    () =>
      setStepUpHandler(() => {
        if (pending.current) return pending.current.promise;
        let resolve!: (ok: boolean) => void;
        const promise = new Promise<boolean>((r) => (resolve = r));
        pending.current = { promise, resolve };
        setPassword('');
        setError(null);
        setOpen(true);
        return promise;
      }),
    []
  );

  function finish(ok: boolean) {
    pending.current?.resolve(ok);
    pending.current = null;
    setOpen(false);
    setPassword('');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!password) return setError('Enter your password.');
    setBusy(true);
    setError(null);
    try {
      await api.account.stepUp({ password });
      finish(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => !next && finish(false)}
      title="Confirm it’s you"
      description="This change needs your password again. You won’t be asked for the next 5 minutes on this device."
      size="sm"
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {error && (
          <Alert tone="error" title="Not confirmed">
            {error}
          </Alert>
        )}
        <FormField label="Password" required>
          <PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </FormField>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => finish(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="dark" leftIcon={<ShieldCheck className="size-4" />} loading={busy} loadingText="Checking">
            Confirm
          </Button>
        </div>
      </form>
    </Modal>
  );
}
