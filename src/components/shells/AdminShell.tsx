'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import { ChevronsLeft, ChevronsRight, Menu, ScanBarcode, Search } from 'lucide-react';
import { cn } from '@/lib/cn';
import { overlay, spring } from '@/lib/motion';
import { GlobalSearch } from '@/components/admin/GlobalSearch';
import { NotificationsButton } from '@/components/admin/NotificationsButton';
import { usePrefetchRoute } from '@/components/admin/prefetch';
import { RequireRole } from '@/components/auth/RequireRole';
import { useSession } from '@/components/auth/SessionProvider';
import { ROLE_HOME, roleCanAccess } from '@/lib/auth/redirect';
import { RoleGate } from '@/components/auth/RoleGate';
import { SessionExpiredModal } from '@/components/auth/SessionExpiredModal';
import { ForbiddenNotice } from '@/components/auth/ForbiddenNotice';
import { StepUpDialog } from '@/components/auth/StepUpDialog';
import { UserMenu } from '@/components/auth/UserMenu';
import { StoreProvider } from '@/components/settings/StoreProvider';
import { Drawer } from '@/components/ui/Drawer';
import { IconButton } from '@/components/ui/IconButton';
import { Modal } from '@/components/ui/Modal';
import { focusRing } from '@/components/ui/styles';
import { useStoredFlag } from '@/hooks/useStoredFlag';
import { Brand } from './Brand';
import { OfflineBanner } from './OfflineBanner';
import { SkipLink } from './SkipLink';
import { ADMIN_NAV, activeHref } from './nav';

export interface AdminShellProps {
  children: ReactNode;
  /** Page actions on the right of the top bar, before the user menu. */
  actions?: ReactNode;
}

const ALL_HREFS = ADMIN_NAV.flatMap((g) => g.items.map((i) => i.href));
const COLLAPSED_KEY = 'tbv_admin_sidebar_collapsed';

function SidebarNav({ tone, collapsed = false, onNavigate }: { tone: 'dark' | 'light'; collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const current = activeHref(pathname, ALL_HREFS);
  const prefetch = usePrefetchRoute();
  const dark = tone === 'dark';
  const { session } = useSession();
  const role = session?.user.role;
  // A group whose items are all hidden for this role (Staff: Administration, D-140) drops its heading too.
  const groups = ADMIN_NAV.filter((g) => !role || g.items.some((i) => !i.roles || i.roles.includes(role)));
  return (
    <nav aria-label="Admin" className="flex flex-col gap-6">
      {groups.map((group) => (
        <div key={group.label} className="flex flex-col gap-1">
          {collapsed ? (
            <div aria-hidden="true" className="mx-3 h-px bg-ink-hover first:hidden" />
          ) : (
            <p className={cn('px-3 text-xs font-medium uppercase tracking-eyebrow', dark ? 'text-ink-muted' : 'text-fg-subtle')}>{group.label}</p>
          )}
          <ul className="flex flex-col">
            {group.items.map(({ href, label, icon: Icon, roles }) => {
              const active = href === current;
              const link = (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    // Warm the page's data on intent (Next already prefetches the route's code).
                    onMouseEnter={() => prefetch(href)}
                    onFocus={() => prefetch(href)}
                    onTouchStart={() => prefetch(href)}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? label : undefined}
                    className={cn(
                      'relative flex min-h-target items-center gap-3 rounded-md px-3 text-sm transition-colors duration-fast',
                      collapsed && 'justify-center px-0',
                      dark
                        ? active ? 'bg-ink-hover font-semibold text-white' : 'text-ink-muted hover:bg-ink-hover hover:text-white'
                        : active ? 'bg-surface-sunken font-semibold text-fg' : 'text-fg-secondary hover:bg-surface-hover hover:text-fg',
                      focusRing
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId={`admin-nav-${tone}`}
                        transition={spring.snappy}
                        aria-hidden="true"
                        className={cn('absolute inset-y-2 left-0 w-0.5 rounded-full', dark ? 'bg-primary-on-dark' : 'bg-primary')}
                      />
                    )}
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    {collapsed ? (
                      <span className="sr-only">{label}</span>
                    ) : (
                      <motion.span variants={overlay} initial="hidden" animate="show">
                        {label}
                      </motion.span>
                    )}
                  </Link>
                </li>
              );
              return roles ? (
                <RoleGate key={href} roles={roles}>
                  {link}
                </RoleGate>
              ) : (
                link
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function OpenPosLink({ dark, collapsed = false }: { dark: boolean; collapsed?: boolean }) {
  return (
    <Link
      href="/pos"
      title={collapsed ? 'Open POS' : undefined}
      className={cn(
        'flex min-h-target items-center justify-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors duration-fast',
        dark ? 'border-ink-muted text-white hover:bg-ink-hover' : 'border-ink text-fg hover:bg-surface-hover',
        collapsed && 'px-0',
        focusRing
      )}
    >
      <ScanBarcode className="size-4" aria-hidden="true" />
      <span className={collapsed ? 'sr-only' : undefined}>Open POS</span>
    </Link>
  );
}

export function AdminShell({ children, actions }: AdminShellProps) {
  const [navOpen, setNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [collapsed, setCollapsed] = useStoredFlag(COLLAPSED_KEY);
  const pathname = usePathname();
  const { session } = useSession();
  const current = activeHref(pathname, ALL_HREFS);
  const title = ADMIN_NAV.flatMap((g) => g.items).find((i) => i.href === current)?.label ?? 'Admin';

  return (
    <StoreProvider>
      <div data-density="compact" className="min-h-dvh bg-bg">
        <SkipLink />
        {/* Width switches instantly (no width animation, D-75); labels fade in. */}
        <aside
          className={cn(
            'on-dark fixed inset-y-0 left-0 z-nav hidden flex-col gap-8 overflow-y-auto bg-ink-raised py-6 text-white lg:flex',
            collapsed ? 'w-sidebar-collapsed px-2' : 'w-sidebar px-3'
          )}
        >
          <Link href={ROLE_HOME[session?.user.role ?? 'admin']} className={cn('rounded-md', collapsed ? 'self-center px-1' : 'px-3', focusRing)} aria-label="The Bridal Vault, home">
            {collapsed ? <span className="font-display text-2xl font-medium italic leading-none" aria-hidden="true">BV</span> : <Brand size="md" />}
          </Link>
          <SidebarNav tone="dark" collapsed={collapsed} />
          <div className="mt-auto flex flex-col gap-2 px-1">
            <OpenPosLink dark collapsed={collapsed} />
          </div>
        </aside>

        <div className={cn('flex min-h-dvh flex-col', collapsed ? 'lg:pl-sidebar-collapsed' : 'lg:pl-sidebar')}>
          <header className="sticky top-0 z-sticky flex h-topbar items-center gap-3 border-b border-line bg-surface px-4 lg:px-8">
            <IconButton label="Open navigation" icon={<Menu />} className="lg:hidden" onClick={() => setNavOpen(true)} />
            <IconButton
              label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              icon={collapsed ? <ChevronsRight /> : <ChevronsLeft />}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
              className="hidden lg:inline-flex"
            />
            <p className="hidden shrink-0 text-sm font-semibold text-fg sm:block xl:w-40" aria-hidden="true">
              {title}
            </p>
            <div className="hidden max-w-xl flex-1 md:block">
              <GlobalSearch shortcut />
            </div>
            <div className="ml-auto flex items-center gap-1 sm:gap-2">
              <IconButton label="Search" icon={<Search />} className="md:hidden" onClick={() => setSearchOpen(true)} />
              {actions}
              <NotificationsButton />
              <UserMenu asMenu />
            </div>
          </header>
          <OfflineBanner message="Changes can’t be saved until the connection is back." />
          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-content flex-1 px-4 py-6 outline-none lg:px-8 lg:py-8">
            <RequireRole roles={roleCanAccess('staff', pathname) ? ['admin', 'staff'] : ['admin']}>{children}</RequireRole>
          </main>
        </div>

        <SessionExpiredModal />
        <StepUpDialog />
        <ForbiddenNotice />
        <Drawer open={navOpen} onOpenChange={setNavOpen} title="Navigation" hideTitle side="left" className="max-w-sidebar">
          <div className="flex flex-col gap-6">
            <Brand size="md" />
            <SidebarNav tone="light" onNavigate={() => setNavOpen(false)} />
            <OpenPosLink dark={false} />
          </div>
        </Drawer>
        <Modal open={searchOpen} onOpenChange={setSearchOpen} title="Search" description="Products, customers and invoice numbers." className="sm:mb-auto sm:mt-16">
          <div className="pb-48">
            <GlobalSearch autoFocus onNavigate={() => setSearchOpen(false)} />
          </div>
        </Modal>
      </div>
    </StoreProvider>
  );
}
