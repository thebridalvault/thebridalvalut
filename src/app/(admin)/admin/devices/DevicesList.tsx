'use client';

import { useState, type FormEvent } from 'react';
import { Ban, CheckCircle2, Clock, KeyRound, MonitorSmartphone, MoreHorizontal, Pencil, Plus, Timer } from 'lucide-react';
import { PageHeader } from '@/components/admin/PageHeader';
import { useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Menu, type MenuEntry } from '@/components/ui/Menu';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { formatCountdown, useCountdown, type Lock } from '@/hooks/useCountdown';
import { useOnline } from '@/hooks/useOnline';
import { invalidate, useQuery } from '@/hooks/useQuery';
import { DEVICE_NAME_MAX } from '@/lib/kiosk-constants';
import { api, errorMessage, type DeviceDTO, type DevicePairingCode } from '@/services';

/** The cache key the page and its prefetch share. */
export const DEVICES_KEY = 'devices';

const refresh = () => void invalidate(DEVICES_KEY);

/** AD-07 (gap G-05): kiosk tablets, their pairing codes, rename and revoke. Admin only. */
export function DevicesList() {
  const { toast } = useToast();
  const { instant } = useStore();
  const online = useOnline();
  const list = useQuery(DEVICES_KEY, () => api.devices.list());
  const [naming, setNaming] = useState<{ device?: DeviceDTO } | null>(null);
  const [code, setCode] = useState<Shown | null>(null);
  // The countdown starts from the code's expiry, worked out when it arrives.
  const show = (c: DevicePairingCode) => setCode({ data: c, lock: { seconds: Math.max(0, Math.round((Date.parse(c.expiresAt) - Date.now()) / 1000)) } });
  const [revoking, setRevoking] = useState<DeviceDTO | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  async function newCode(d: DeviceDTO) {
    try {
      show(await api.devices.newCode(d.id));
      refresh();
    } catch (e) {
      toast({ tone: 'error', title: 'Couldn’t make a code', description: errorMessage(e) });
    }
  }

  async function revoke() {
    if (!revoking) return;
    setRevokeError(null);
    try {
      await api.devices.revoke(revoking.id);
      toast({ tone: 'success', title: `${revoking.name} is revoked`, description: 'It goes back to the pairing screen on its next tap.' });
      refresh();
    } catch (e) {
      setRevokeError(errorMessage(e));
      throw e; // keeps the dialog open
    }
  }

  function actions(d: DeviceDTO): MenuEntry[] {
    return [
      { id: 'rename', label: 'Rename', icon: <Pencil />, onSelect: () => setNaming({ device: d }) },
      {
        id: 'code',
        label: d.pairedAt ? 'Pair a new tablet' : 'New pairing code',
        icon: <KeyRound />,
        description: d.pairedAt ? 'Makes a code; the tablet that uses it replaces this one.' : 'The old code stops working.',
        onSelect: () => void newCode(d),
      },
      { type: 'separator', id: 'sep' },
      { id: 'revoke', label: 'Revoke', icon: <Ban />, description: 'The tablet stops showing the catalogue straight away.', onSelect: () => setRevoking(d) },
    ];
  }

  function status(d: DeviceDTO) {
    if (d.revokedAt) return <Badge size="sm" tone="neutral" icon={<Ban />}>Revoked</Badge>;
    if (d.pairingPending) return <Badge size="sm" tone="info" icon={<Timer />}>Waiting for the code</Badge>;
    if (d.pairedAt) return <Badge size="sm" tone="success" icon={<CheckCircle2 />}>Paired</Badge>;
    return <Badge size="sm" tone="warning" icon={<Clock />}>Code expired</Badge>;
  }

  const columns: DataTableColumn<DeviceDTO>[] = [
    { id: 'name', header: 'Name', cell: (d) => <span className="font-medium text-fg">{d.name}</span> },
    {
      id: 'status',
      header: 'Status',
      cell: (d) => (
        <span className="flex flex-col items-start gap-0.5">
          {status(d)}
          {d.revokedAt && <span className="text-xs text-fg-subtle">{instant(d.revokedAt)}</span>}
          {d.pairingPending && d.pairingExpiresAt && <span className="text-xs text-fg-subtle">Code works until {instant(d.pairingExpiresAt, { hour: 'numeric', minute: '2-digit' })}</span>}
        </span>
      ),
    },
    { id: 'paired', header: 'Paired', cell: (d) => <span className="text-fg-secondary tabular-nums">{d.pairedAt ? instant(d.pairedAt) : 'Not yet'}</span> },
    { id: 'seen', header: 'Last seen', cell: (d) => <span className="text-fg-secondary tabular-nums">{d.lastSeenAt ? instant(d.lastSeenAt) : 'Never'}</span> },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      className: 'w-16',
      cell: (d) =>
        d.revokedAt ? null : (
          <Menu
            label={`Actions for ${d.name}`}
            items={actions(d)}
            trigger={(props) => <IconButton {...props} label={`Actions for ${d.name}`} icon={<MoreHorizontal />} size="sm" disabled={!online} disabledReason="You’re offline." />}
          />
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Kiosk devices"
        description="Tablets that show the catalogue to customers. Each one pairs once with a code; revoke a lost or replaced tablet here."
        actions={
          <Button leftIcon={<Plus className="size-4" />} onClick={() => setNaming({})} disabled={!online} disabledReason="You’re offline.">
            Add kiosk
          </Button>
        }
      />
      <DataTable
        caption="Kiosk devices"
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(d) => d.id}
        loading={list.pending && !list.data}
        refreshing={list.stale}
        error={list.error && !list.data ? { message: errorMessage(list.error), onRetry: list.reload } : null}
        empty={{ title: 'No kiosks paired', description: 'Add a kiosk, then type its code on the tablet at /kiosk/pair.', action: <Button size="sm" variant="outline" leftIcon={<Plus className="size-4" />} onClick={() => setNaming({})}>Add kiosk</Button> }}
      />
      <p className="mt-4 text-sm text-fg-subtle">A tablet can only browse the catalogue and send wishlists. Last seen updates every few minutes while it’s in use.</p>

      <NameModal
        target={naming}
        onClose={() => setNaming(null)}
        onCreated={(c) => {
          show(c);
          refresh();
        }}
        onRenamed={(d) => {
          refresh();
          toast({ tone: 'success', title: `Renamed to ${d.name}` });
        }}
      />
      <PairingCodeDialog code={code} onClose={() => setCode(null)} onRenew={(d) => void newCode(d)} />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRevoking(null);
            setRevokeError(null);
          }
        }}
        destructive
        confirmVariant="dark"
        title={revoking ? `Revoke ${revoking.name}?` : ''}
        description="The tablet stops showing the catalogue on its next tap and goes back to the pairing screen. Wishlists it already sent stay in the POS queue. To use it again, add it as a new kiosk."
        confirmLabel="Revoke"
        cancelLabel="Keep it"
        onConfirm={revoke}
      >
        {revokeError && <Alert tone="error">{revokeError}</Alert>}
      </ConfirmDialog>
    </>
  );
}

/** Add a kiosk (then show its code) or rename one. */
function NameModal({ target, onClose, onCreated, onRenamed }: { target: { device?: DeviceDTO } | null; onClose: () => void; onCreated: (c: DevicePairingCode) => void; onRenamed: (d: DeviceDTO) => void }) {
  const [state, setState] = useState<{ for: { device?: DeviceDTO } | null; name: string; error: string | null; saving: boolean }>({ for: null, name: '', error: null, saving: false });
  // Start from the device's name each time the dialog opens for a different target.
  const current = state.for === target ? state : { for: target, name: target?.device?.name ?? '', error: null, saving: false };
  const set = (patch: Partial<typeof state>) => setState({ ...current, ...patch });
  const editing = Boolean(target?.device);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    const name = current.name.trim();
    if (!name) return set({ error: 'Name the kiosk, e.g. “Front window tablet”.' });
    set({ saving: true, error: null });
    try {
      if (target?.device) onRenamed((await api.devices.rename(target.device.id, { name })).device);
      else onCreated(await api.devices.create({ name }));
      setState({ for: null, name: '', error: null, saving: false });
      onClose();
    } catch (err) {
      set({ saving: false, error: errorMessage(err) });
    }
  }

  return (
    <Modal
      open={target !== null}
      onOpenChange={(open) => !open && !current.saving && onClose()}
      dismissible={!current.saving}
      size="sm"
      title={editing ? `Rename ${target?.device?.name}` : 'Add a kiosk'}
      description={editing ? undefined : 'Name it after where it stands. You’ll get an 8-digit code to type on the tablet.'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={current.saving}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={current.saving} loadingText={editing ? 'Saving' : 'Creating'}>
            {editing ? 'Save name' : 'Get pairing code'}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <FormField label="Name" error={current.error ?? undefined} required>
          <Input value={current.name} maxLength={DEVICE_NAME_MAX} autoFocus placeholder="Front window tablet" onChange={(e) => set({ name: e.target.value, error: null })} />
        </FormField>
      </form>
    </Modal>
  );
}

interface Shown {
  data: DevicePairingCode;
  lock: Lock;
}

/** The code in large digits with its 10-minute countdown (screen-inventory AD-07). Shown once. */
function PairingCodeDialog({ code: shown, onClose, onRenew }: { code: Shown | null; onClose: () => void; onRenew: (d: DeviceDTO) => void }) {
  const left = useCountdown(shown?.lock ?? null);
  const code = shown?.data ?? null;
  const expired = code !== null && left <= 0;
  const digits = code?.pairingCode ?? '';

  return (
    <Modal
      open={code !== null}
      onOpenChange={(open) => !open && onClose()}
      size="sm"
      title={code ? `Pair ${code.device.name}` : 'Pairing code'}
      description="On the tablet, open /kiosk/pair and type this code. It works once."
      footer={
        expired && code ? (
          <Button leftIcon={<KeyRound className="size-4" />} onClick={() => onRenew(code.device)}>
            New code
          </Button>
        ) : (
          <Button onClick={onClose}>Done</Button>
        )
      }
    >
      <div className="flex flex-col items-center gap-4 py-2">
        <MonitorSmartphone className="size-8 text-fg-subtle" aria-hidden="true" />
        <p className={expired ? 'text-5xl font-semibold tracking-[0.2em] text-fg-subtle line-through lining-nums tabular-nums' : 'text-5xl font-semibold tracking-[0.2em] text-fg lining-nums tabular-nums'} aria-label={`Code ${digits.split('').join(' ')}`}>
          {digits.slice(0, 4)} {digits.slice(4)}
        </p>
        <p className="text-sm text-fg-secondary" role="timer" aria-live="off">
          {expired ? 'This code has expired.' : <>Expires in <span className="font-medium tabular-nums text-fg">{formatCountdown(left)}</span></>}
        </p>
        <p className="text-center text-sm text-fg-subtle">You won’t see this code again. If it runs out, make a new one from the kiosk’s menu.</p>
      </div>
    </Modal>
  );
}
