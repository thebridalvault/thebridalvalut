'use client';

import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import { LayoutDashboard } from 'lucide-react';
import { cn } from '@/lib/cn';
import { spring } from '@/lib/motion';
import { focusRing } from '@/components/ui/styles';
import { StoreProvider } from '@/components/settings/StoreProvider';
import { Brand } from './Brand';
import { OfflineBanner } from './OfflineBanner';
import { SkipLink } from './SkipLink';
import { POS_NAV, activeHref } from './nav';
import { ScreenAreaProvider } from './paths';
import { PosCartHydrator } from '@/components/pos/PosCartHydrator';
import { PosStatusBar } from '@/components/pos/PosStatusBar';
import { POS_SHORTCUTS, dispatchPosAction, shortcutFor } from '@/components/pos/shortcuts';
import { RoleGate } from '@/components/auth/RoleGate';
import { SessionExpiredModal } from '@/components/auth/SessionExpiredModal';
import { ForbiddenNotice } from '@/components/auth/ForbiddenNotice';
import { StepUpDialog } from '@/components/auth/StepUpDialog';
import { UserMenu } from '@/components/auth/UserMenu';
import { isDialogOpen } from '@/components/ui/dialog-state';

export interface PosShellProps {
  children: ReactNode;
  actions?: ReactNode;
}

/* colour-system.md: on the POS, cherry appears only on Checkout. */


/*
 * Global POS shortcuts (CLAUDE.md, D-132): F2 search, F4 checkout, Esc back to scan, plus the
 * register's F-keys, broadcast as actions. Not while a dialog is open: Esc closes it instead.
 */
function usePosShortcuts() {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const s = shortcutFor(e);
      if (!s) return;
      if (s.action === 'back') {
        if (!e.defaultPrevented && !isDialogOpen()) document.querySelector<HTMLElement>('[data-scan-input]')?.focus();
        return;
      }
      e.preventDefault();
      if (isDialogOpen()) return;
      if (s.action === 'search') {
        const el = document.querySelector<HTMLInputElement>('[data-pos-search]');
        el?.focus();
        el?.select();
        return;
      }
      dispatchPosAction(s.action);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}

export function PosShell({ children, actions }: PosShellProps) {
  usePosShortcuts();
  const pathname = usePathname();
  const current = activeHref(pathname, POS_NAV.map((i) => i.href));

  return (
    // The shared screens (bookings, customers) format money and dates from the store settings and link within the POS (D-212).
    <StoreProvider>
      <ScreenAreaProvider area="pos">
        <div data-surface="pos" data-density="compact" className="flex h-dvh flex-col bg-bg">
          <SkipLink />
          <header className="on-dark flex h-posbar shrink-0 items-center gap-4 bg-ink px-4 text-white">
            {/* The wordmark from 1280 px: at 1024 the five screens and the till controls need the room (Register is home anyway). */}
            <Link href="/pos" className={cn('hidden shrink-0 rounded-md px-2 xl:block', focusRing)} aria-label="The Bridal Vault, register">
              <Brand size="sm" />
            </Link>
            <nav aria-label="POS" className="min-w-0 flex-1 overflow-x-auto">
              <ul className="flex gap-1">
                {POS_NAV.map(({ href, label, icon: Icon }) => {
                  const active = href === current;
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'relative flex min-h-target items-center gap-2 whitespace-nowrap rounded-md px-3 text-base font-medium transition-colors duration-fast xl:px-4',
                          active ? 'bg-ink-raised text-white' : 'text-ink-muted hover:bg-ink-raised hover:text-white',
                          focusRing
                        )}
                      >
                        <Icon className="size-5" aria-hidden="true" />
                        {label}
                        {active && (
                          <motion.span layoutId="pos-nav" transition={spring.snappy} aria-hidden="true" className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-white" />
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <div className="flex shrink-0 items-center gap-3">
              <PosStatusBar />
              {actions}
              {/* Admins also work the counter (D-26); only they get the way back to the dashboard. */}
              <RoleGate roles={['admin']}>
                <Link href="/admin" className={cn('flex min-h-target items-center gap-2 rounded-md px-3 text-sm font-medium text-ink-muted hover:bg-ink-raised hover:text-white', focusRing)}>
                  <LayoutDashboard className="size-4" aria-hidden="true" />
                  <span className="hidden lg:inline">Admin</span>
                  <span className="sr-only lg:hidden">Admin dashboard</span>
                </Link>
              </RoleGate>
              <UserMenu tone="dark" compact />
            </div>
          </header>
          <OfflineBanner message="Checkout, payments and booking actions are disabled. Your cart is kept." />
          <main id="main" tabIndex={-1} className="min-h-0 flex-1 overflow-auto p-4 outline-none">
            {children}
          </main>
          {/* Cherry is reserved for Checkout on the POS, so this uses the dark button. */}
          <SessionExpiredModal actionVariant="dark" />
          <StepUpDialog />
          <ForbiddenNotice />
          <PosCartHydrator />
          <footer className="flex shrink-0 items-center gap-x-3 gap-y-1 overflow-x-auto border-t border-line bg-surface px-4 py-1.5 text-sm text-fg-secondary xl:gap-x-5">
            <span className="sr-only">Keyboard shortcuts:</span>
            {POS_SHORTCUTS.filter((s) => s.footer && s.action !== 'help').map((s) => (
              <span key={s.keys} className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                <kbd className="rounded-sm border border-line-strong bg-surface-muted px-1.5 py-0.5 font-sans text-xs font-semibold text-fg">{s.keys}</kbd>
                {s.label}
              </span>
            ))}
            <button
              type="button"
              onClick={() => dispatchPosAction('help')}
              className={cn('ml-auto inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 font-medium text-fg hover:bg-surface-muted', focusRing)}
            >
              <kbd className="rounded-sm border border-line-strong bg-surface-muted px-1.5 py-0.5 font-sans text-xs font-semibold">F1</kbd>
              All shortcuts
            </button>
          </footer>
        </div>
      </ScreenAreaProvider>
    </StoreProvider>
  );
}
