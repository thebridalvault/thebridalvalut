'use client';

import { useState, type ReactNode } from 'react';
import { Ban, CheckCircle2, Clock, KeyRound, Mail, MailX, MoreHorizontal, RotateCcw, Send, Shield, ShieldCheck, UserPlus, UserRound, UserX } from 'lucide-react';
import { CopyLink } from '@/components/admin/CopyLink';
import { lazyComponent } from '@/components/lazy';
import { FilterBar, SelectFilter } from '@/components/admin/FilterBar';
import { PageHeader } from '@/components/admin/PageHeader';
import { LIST_PAGE_SIZE } from '@/components/admin/prefetch';
import { useSession } from '@/components/auth/SessionProvider';
import { useStore } from '@/components/settings/StoreProvider';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, type MenuEntry } from '@/components/ui/Menu';
import { Modal } from '@/components/ui/Modal';
import { RadioGroup } from '@/components/ui/RadioGroup';
import { useToast } from '@/components/ui/Toast';
import { useNow } from '@/hooks/useNow';
import { useOnline } from '@/hooks/useOnline';
import { usePagedList } from '@/hooks/usePagedList';
import { invalidate } from '@/hooks/useQuery';
import { api, errorMessage, type InviteLink, type UserDTO } from '@/services';
import type { UserRole, UserStatus } from '@/validators/user';
import { ROLE_OPTIONS } from './roles';

// The invite form (react-hook-form + zod) loads when first opened, not with the list (D-94).
const InviteModal = lazyComponent(() => import('./InviteModal').then((m) => m.InviteModal));

const SELF_ROLE_REASON = 'You can’t change your own role. Ask another admin.';
const SELF_DEACTIVATE_REASON = 'You can’t deactivate your own account. Ask another admin.';

type Confirm =
  | { kind: 'deactivate' | 'reactivate' | 'revoke' | 'reset'; user: UserDTO }
  | null;

const firstName = (u: UserDTO) => u.name.split(' ')[0]!;

/** AD-06. Admins invite, change roles, deactivate, reactivate and send links. Admins can't change themselves (D-81). */
export function StaffManagement() {
  const { session } = useSession();
  const me = session?.user.id;
  const { toast } = useToast();
  const { instant } = useStore();
  const now = useNow();
  const online = useOnline();
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [inviteOpen, setInviteOpenState] = useState(false);
  const [inviteUsed, setInviteUsed] = useState(false);
  const setInviteOpen = (open: boolean) => {
    if (open) setInviteUsed(true);
    setInviteOpenState(open);
  };
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [roleTarget, setRoleTarget] = useState<UserDTO | null>(null);
  const [link, setLink] = useState<{ title: string; body: ReactNode; link: InviteLink } | null>(null);

  const filters = { status: (status || undefined) as UserStatus | undefined, role: (role || undefined) as UserRole | undefined };
  const list = usePagedList('users', filters, (args) => api.users.list(args), LIST_PAGE_SIZE.users);
  const filtered = Boolean(status || role);
  // A change can move people between pages and filters, so refresh every cached page of the list.
  const refreshUsers = () => void invalidate('users:');

  async function resend(user: UserDTO) {
    try {
      const invite = await api.users.sendInvite(user.id, { purpose: 'invite' });
      refreshUsers();
      setLink({
        title: `New invite for ${user.name}`,
        body: <>We’ve emailed a fresh link to <span className="font-medium text-fg">{user.email}</span>. Any earlier link has stopped working.</>,
        link: invite,
      });
    } catch (e) {
      toast({ tone: 'error', title: 'Couldn’t send the invite', description: errorMessage(e) });
    }
  }

  async function runConfirm() {
    if (!confirm) return;
    const { kind, user } = confirm;
    setConfirmError(null);
    try {
      if (kind === 'deactivate' || kind === 'reactivate') {
        await api.users.update(user.id, { status: kind === 'deactivate' ? 'deactivated' : 'active' });
        toast({ tone: 'success', title: kind === 'deactivate' ? `${user.name} is deactivated` : `${user.name} can sign in again` });
      } else if (kind === 'revoke') {
        await api.users.revokeInvite(user.id);
        toast({ tone: 'success', title: `Invite for ${user.name} cancelled` });
      } else {
        const reset = await api.users.sendInvite(user.id, { purpose: 'reset' });
        setLink({
          title: `Reset link for ${user.name}`,
          body: <>We’ve emailed it to <span className="font-medium text-fg">{user.email}</span>. Their current password keeps working until they choose a new one.</>,
          link: reset,
        });
      }
      refreshUsers();
    } catch (e) {
      setConfirmError(errorMessage(e));
      throw e; // keeps the dialog open
    }
  }

  function actions(u: UserDTO): MenuEntry[] {
    const self = u.id === me;
    const changeRole: MenuEntry = { id: 'role', label: 'Change role', icon: <Shield />, disabled: self, description: self ? SELF_ROLE_REASON : undefined, onSelect: () => setRoleTarget(u) };
    if (u.status === 'active') {
      return [
        changeRole,
        { id: 'reset', label: 'Send password reset link', icon: <KeyRound />, onSelect: () => setConfirm({ kind: 'reset', user: u }) },
        { type: 'separator', id: 'sep' },
        { id: 'deactivate', label: 'Deactivate', icon: <UserX />, disabled: self, description: self ? SELF_DEACTIVATE_REASON : 'They can’t sign in until reactivated.', onSelect: () => setConfirm({ kind: 'deactivate', user: u }) },
      ];
    }
    if (u.status === 'invited') {
      return [
        { id: 'resend', label: u.invite ? 'Resend invite' : 'Send new invite', icon: <Send />, description: 'Emails a fresh link. Any earlier link stops working.', onSelect: () => void resend(u) },
        changeRole,
        ...(u.invite ? [{ type: 'separator', id: 'sep' } as const, { id: 'revoke', label: 'Cancel invite', icon: <MailX />, onSelect: () => setConfirm({ kind: 'revoke', user: u }) }] : []),
      ];
    }
    return [{ id: 'reactivate', label: 'Reactivate', icon: <RotateCcw />, description: 'They can sign in again with their password.', onSelect: () => setConfirm({ kind: 'reactivate', user: u }) }];
  }

  function statusBadge(u: UserDTO) {
    if (u.status === 'active') return <Badge size="sm" tone="success" icon={<CheckCircle2 />}>Active</Badge>;
    if (u.status === 'deactivated') return <Badge size="sm" tone="neutral" icon={<Ban />}>Deactivated</Badge>;
    if (!u.invite) return <Badge size="sm" tone="neutral" icon={<MailX />}>Invite cancelled</Badge>;
    const expired = now !== null && Date.parse(u.invite.expiresAt) <= now;
    return expired ? (
      <Badge size="sm" tone="warning" icon={<Clock />}>Invite expired</Badge>
    ) : (
      <Badge size="sm" tone="info" icon={<Mail />}>Invite pending</Badge>
    );
  }

  const columns: DataTableColumn<UserDTO>[] = [
    {
      id: 'name',
      header: 'Name',
      cell: (u) => (
        <span className="flex flex-col">
          <span className="flex items-center gap-2 font-medium text-fg">
            {u.name}
            {u.id === me && <Badge size="sm" tone="dark">You</Badge>}
          </span>
          <span className="text-xs text-fg-subtle">{u.email}</span>
        </span>
      ),
    },
    {
      id: 'role',
      header: 'Role',
      cell: (u) =>
        u.role === 'admin' ? (
          <Badge size="sm" tone="primary" icon={<ShieldCheck />}>Admin</Badge>
        ) : (
          <Badge size="sm" tone="neutral" icon={<UserRound />}>Staff</Badge>
        ),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (u) => (
        <span className="flex flex-col items-start gap-0.5">
          {statusBadge(u)}
          {u.status === 'invited' && u.invite && <span className="text-xs text-fg-subtle">{now !== null && Date.parse(u.invite.expiresAt) <= now ? 'Expired' : 'Expires'} {instant(u.invite.expiresAt)}</span>}
        </span>
      ),
    },
    { id: 'last', header: 'Last sign-in', cell: (u) => <span className="text-fg-secondary">{u.lastLoginAt ? instant(u.lastLoginAt) : u.status === 'invited' ? 'Not yet' : 'Never'}</span> },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      className: 'w-16',
      cell: (u) => (
        <Menu
          label={`Actions for ${u.name}`}
          items={actions(u)}
          trigger={(props) => <IconButton {...props} label={`Actions for ${u.name}`} icon={<MoreHorizontal />} size="sm" disabled={!online} disabledReason="You’re offline." />}
        />
      ),
    },
  ];

  const c = confirm;
  return (
    <>
      <PageHeader
        title="Staff"
        description="Who can sign in to the POS and this dashboard."
        actions={
          <Button leftIcon={<UserPlus className="size-4" />} onClick={() => setInviteOpen(true)} onMouseEnter={() => void InviteModal.preload()} onFocus={() => void InviteModal.preload()} disabled={!online} disabledReason="You’re offline.">
            Invite staff
          </Button>
        }
      />
      <FilterBar>
        <SelectFilter label="Status" value={status} onChange={setStatus} options={[{ value: '', label: 'Everyone' }, { value: 'active', label: 'Active' }, { value: 'invited', label: 'Invited' }, { value: 'deactivated', label: 'Deactivated' }]} />
        <SelectFilter label="Role" value={role} onChange={setRole} options={[{ value: '', label: 'Any role' }, { value: 'admin', label: 'Admins' }, { value: 'staff', label: 'Staff' }]} />
      </FilterBar>
      <DataTable
        caption="Staff"
        columns={columns}
        rows={list.data?.items ?? []}
        getRowId={(u) => u.id}
        {...list.tableState}
        error={list.error ? { message: errorMessage(list.error), onRetry: list.reload } : null}
        pageSize={list.pageSize}
        manual={{ total: list.data?.total ?? 0, page: list.page, onPageChange: list.setPage }}
        empty={
          filtered
            ? { title: 'Nobody matches these filters', action: <Button variant="ghost" size="sm" onClick={() => { setStatus(''); setRole(''); }}>Clear filters</Button> }
            : { title: 'No staff yet', description: 'Invite your team so everyone signs in as themselves.' }
        }
      />
      {!filtered && list.data?.total === 1 && (
        <Alert tone="info" title="Only you so far" className="mt-4" action={<Button size="sm" variant="outline" onClick={() => setInviteOpen(true)}>Invite staff</Button>}>
          Invite your team so every sale and booking is recorded under the right name. Consider a second admin too, so the store is never locked out.
        </Alert>
      )}
      <p className="mt-4 text-sm text-fg-subtle">You can’t change your own role or deactivate yourself, so the store always keeps an admin. Another admin can do it for you.</p>

      {inviteUsed && <InviteModal open={inviteOpen} onOpenChange={setInviteOpen} onInvited={refreshUsers} />}

      <RoleModal user={roleTarget} onClose={() => setRoleTarget(null)} onSaved={(u) => { refreshUsers(); toast({ tone: 'success', title: `${u.name} is now ${u.role === 'admin' ? 'an admin' : 'staff'}` }); }} />

      <ConfirmDialog
        open={c !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirm(null);
            setConfirmError(null);
          }
        }}
        destructive={c?.kind === 'deactivate' || c?.kind === 'revoke'}
        confirmVariant="dark"
        confirmIcon={c?.kind === 'reset' ? <KeyRound className="size-4" /> : c?.kind === 'reactivate' ? <RotateCcw className="size-4" /> : undefined}
        title={
          c?.kind === 'deactivate' ? `Deactivate ${c.user.name}?`
          : c?.kind === 'reactivate' ? `Reactivate ${c.user.name}?`
          : c?.kind === 'revoke' ? `Cancel ${c.user.name}’s invite?`
          : c ? `Send ${c.user.name} a password reset link?` : ''
        }
        description={
          c?.kind === 'deactivate' ? `${firstName(c.user)} won’t be able to sign in, and any open session ends within a minute. Their sales, bookings and history stay on record. You can reactivate them later.`
          : c?.kind === 'reactivate' ? `${firstName(c.user)} can sign in again with their existing password. If they’ve forgotten it, send a reset link afterwards.`
          : c?.kind === 'revoke' ? `The link we sent stops working. ${firstName(c.user)} stays on the list so you can send a new invite later.`
          : c ? `We’ll email a link to ${c.user.email} that works once and expires in 1 hour. You’ll also see the link here to share yourself.` : undefined
        }
        confirmLabel={
          c?.kind === 'deactivate' ? `Deactivate ${firstName(c.user)}`
          : c?.kind === 'reactivate' ? `Reactivate ${firstName(c.user)}`
          : c?.kind === 'revoke' ? 'Cancel invite'
          : 'Send reset link'
        }
        cancelLabel={c?.kind === 'revoke' ? 'Keep invite' : 'Cancel'}
        onConfirm={runConfirm}
      >
        {confirmError && <Alert tone="error">{confirmError}</Alert>}
      </ConfirmDialog>

      <Modal open={link !== null} onOpenChange={(open) => !open && setLink(null)} title={link?.title ?? ''} footer={<Button onClick={() => setLink(null)}>Done</Button>}>
        {link && (
          <div className="flex flex-col gap-4">
            <p>{link.body}</p>
            <CopyLink label="Link" url={link.link.url} />
            <p className="text-sm text-fg-subtle">Expires {instant(link.link.expiresAt)}.</p>
          </div>
        )}
      </Modal>
    </>
  );
}

function RoleModal({ user, onClose, onSaved }: { user: UserDTO | null; onClose: () => void; onSaved: (u: UserDTO) => void }) {
  const [state, setState] = useState<{ userId: string | null; role: UserRole | null; error: string | null; saving: boolean }>({ userId: null, role: null, error: null, saving: false });
  // Reset the choice when a different person is opened.
  const current = state.userId === user?.id ? state : { userId: user?.id ?? null, role: user?.role ?? null, error: null, saving: false };
  const set = (patch: Partial<typeof state>) => setState({ ...current, ...patch });

  async function save() {
    if (!user || !current.role) return;
    if (current.role === user.role) return onClose();
    set({ saving: true, error: null });
    try {
      const { user: updated } = await api.users.update(user.id, { role: current.role });
      setState({ userId: null, role: null, error: null, saving: false });
      onSaved(updated);
      onClose();
    } catch (e) {
      set({ saving: false, error: errorMessage(e) });
    }
  }

  return (
    <Modal
      open={user !== null}
      onOpenChange={(open) => !open && !current.saving && onClose()}
      dismissible={!current.saving}
      title={user ? `Change ${user.name}’s role` : 'Change role'}
      description="Takes effect the next time the page loads for them."
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={current.saving}>
            Cancel
          </Button>
          <Button onClick={save} loading={current.saving} loadingText="Saving" disabled={!current.role || current.role === user?.role} disabledReason="Choose a different role.">
            Save role
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {current.error && <Alert tone="error">{current.error}</Alert>}
        <RadioGroup legend="Role" hideLegend options={ROLE_OPTIONS} value={current.role ?? undefined} onValueChange={(role) => set({ role, error: null })} name="change-role" />
      </div>
    </Modal>
  );
}
