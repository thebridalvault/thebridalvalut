'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, LogOut, ScanBarcode, Settings, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useDevLocationState } from '@/hooks/useDevLocationState';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { focusRing } from '@/components/ui/styles';
import { useSession } from './SessionProvider';

const ROLE_LABEL = { admin: 'Admin', staff: 'Staff' } as const;

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
}

/**
 * Signed-in person plus Sign out (with confirmation). `tone="dark"` for ink bars.
 * `asMenu` (admin top bar) puts the person, shortcuts and Sign out in a dropdown menu.
 */
export function UserMenu({ tone = 'light', compact, asMenu }: { tone?: 'light' | 'dark'; compact?: boolean; asMenu?: boolean }) {
  const { session, signOut } = useSession();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  // Dev: ?state=logout opens the confirmation straight away.
  const devLogout = useDevLocationState(['logout'] as const) !== null;
  const [devDismissed, setDevDismissed] = useState(false);
  const open = confirming || (devLogout && !devDismissed);

  if (!session) return null;
  const { name, role } = session.user;
  const dark = tone === 'dark';

  const avatar = (
    <span
      aria-hidden="true"
      className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold', dark ? 'bg-ink-hover text-white' : 'bg-surface-sunken text-fg')}
    >
      {initials(name)}
    </span>
  );
  const confirmDialog = (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        setConfirming(next);
        if (!next) setDevDismissed(true);
      }}
      title="Sign out?"
      description={`You’re signed in as ${name}. Sign out at the end of your shift so the next person signs in as themselves.`}
      confirmLabel="Sign out"
      confirmVariant="dark"
      confirmIcon={<LogOut className="size-4" />}
      onConfirm={async () => {
        await signOut();
        router.replace('/login?reason=signed-out');
      }}
    />
  );

  if (asMenu) {
    return (
      <>
        <Menu
          label="Account"
          trigger={(props) => (
            // Named by its content (WCAG 2.5.3 label in name): name and role, visible from md, read out on phones too.
            <button type="button" {...props} className={cn('flex min-h-target items-center gap-2 rounded-md px-1.5 hover:bg-surface-hover', focusRing)}>
              {avatar}
              <span className="sr-only flex-col text-left leading-tight md:not-sr-only md:flex">
                <span className="text-sm font-medium text-fg">{name}</span>{' '}
                <span className="text-xs text-fg-subtle">{ROLE_LABEL[role]}</span>
              </span>
              <span className="sr-only">, account menu</span>
              <ChevronDown className="size-4 text-fg-subtle" aria-hidden="true" />
            </button>
          )}
          items={[
            { type: 'label', id: 'who', label: <span className="flex flex-col"><span className="font-medium text-fg">{name}</span><span>{session.user.email}</span></span> },
            { type: 'separator', id: 's1' },
            { id: 'pos', label: 'Open POS', icon: <ScanBarcode />, href: '/pos' },
            ...(role === 'admin' ? [{ id: 'settings', label: 'Store settings', icon: <Settings />, href: '/admin/settings' }] : []),
            { id: 'security', label: 'Sign-in and security', icon: <ShieldCheck />, href: '/account/security' },
            { type: 'separator', id: 's2' },
            { id: 'signout', label: 'Sign out', icon: <LogOut />, onSelect: () => setConfirming(true) },
          ]}
        />
        {confirmDialog}
      </>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {avatar}
      <span className={cn('flex flex-col leading-tight', compact && 'sr-only')}>
        <span className={cn('text-sm font-medium', dark ? 'text-white' : 'text-fg')}>{name}</span>
        <span className={cn('text-xs', dark ? 'text-ink-muted' : 'text-fg-subtle')}>{ROLE_LABEL[role]}</span>
      </span>
      <IconButton label="Sign-in and security" icon={<ShieldCheck />} tone={dark ? 'dark' : 'light'} onClick={() => router.push('/account/security')} />
      <IconButton label="Sign out" icon={<LogOut />} tone={dark ? 'dark' : 'light'} onClick={() => setConfirming(true)} />
      {confirmDialog}
    </div>
  );
}
