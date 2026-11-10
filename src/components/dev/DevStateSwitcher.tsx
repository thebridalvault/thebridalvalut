'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FlaskConical } from 'lucide-react';
import { useSession } from '@/components/auth/SessionProvider';
import { linkClass } from '@/components/auth/AuthCard';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Drawer } from '@/components/ui/Drawer';
import { MOCK_PASSWORD, MOCK_SETUP_TOKEN, mockControls, pinMockFlags, pinnedMockFlags, type MockFlag } from '@/lib/auth/mock';

/*
 * Dev-only panel listing every auth state as a link, plus the mock switches.
 * Rendered by the root layout only when NODE_ENV !== 'production' and auth is mocked.
 */

const STATES: { screen: string; links: [label: string, href: string][] }[] = [
  { screen: 'Login', links: [
    ['Default', '/login'],
    ['Wrong credentials (generic)', '/login?state=error'],
    ['Locked out (countdown)', '/login?state=locked'],
    ['No connection', '/login?state=network'],
    ['Submitting', '/login?state=loading'],
    ['Success tick', '/login?state=success'],
    ['After session expired', '/login?reason=session-expired'],
    ['After sign out', '/login?reason=signed-out'],
    ['After password reset', '/login?reason=password-reset&email=staff@bridalvault.test'],
  ] },
  { screen: 'Setup', links: [
    ['Form (no admin yet)', '/setup?mock=needs-setup'],
    ['Wrong setup code', '/setup?mock=needs-setup&state=token-invalid'],
    ['Submitting', '/setup?mock=needs-setup&state=loading'],
    ['Already set up', '/setup'],
    ['Server unreachable', '/setup?mock=network-error'],
    ['Slow check (skeleton)', '/setup?mock=slow,needs-setup'],
  ] },
  { screen: 'Accept invite', links: [
    ['Valid', '/accept-invite/invite-valid'],
    ['Expired', '/accept-invite/invite-expired'],
    ['Already used', '/accept-invite/invite-used'],
    ['Invalid', '/accept-invite/not-a-real-token'],
    ['Checking (slow)', '/accept-invite/invite-valid?mock=slow'],
    ['Server unreachable', '/accept-invite/invite-valid?mock=network-error'],
  ] },
  { screen: 'Sign-up policy', links: [['Informational page', '/signup']] },
  { screen: 'Forgot password', links: [
    ['Form', '/forgot-password'],
    ['Sent', '/forgot-password?state=sent'],
    ['Rate limited', '/forgot-password?state=locked'],
    ['Submitting', '/forgot-password?state=loading'],
  ] },
  { screen: 'Reset password', links: [
    ['Valid', '/reset-password/reset-valid'],
    ['Expired', '/reset-password/reset-expired'],
    ['Already used', '/reset-password/reset-used'],
    ['Invalid', '/reset-password/not-a-real-token'],
    ['Updated', '/reset-password/reset-valid?state=success'],
  ] },
  { screen: 'Signed in (sign in first)', links: [
    ['Unauthorized: staff opens /admin', '/admin/settings'],
    ['Unauthorized page directly', '/unauthorized?from=/admin/settings'],
    ['Session-expired modal', '/admin?state=session-expired'],
    ['Logout confirmation', '/admin?state=logout'],
    ['POS: session expired', '/pos?state=session-expired'],
  ] },
  { screen: 'POS register (sign in first)', links: [
    ['Register', '/pos'],
    ['Checkout loses a race to another terminal (E1)', '/pos?scenario=conflict'],
    ['Slow (skeletons, Checking…)', '/pos?scenario=slow'],
    ['Server errors', '/pos?scenario=error'],
    ['Offline (cached lookups only)', '/pos?scenario=offline'],
    ['Wishlist codes: K7M2QX, R4TD9P, EXP4RD (expired), TKN8WS (claimed)', '/pos'],
    ['Barcodes: TBV0100207 lehenga, TBV0100277 Polki (booked out), TBV9999999 unknown', '/pos'],
  ] },
  { screen: 'Admin (sign in as admin)', links: [
    ['Dashboard', '/admin'],
    ['Dashboard: quiet day', '/admin?scenario=empty'],
    ['Dashboard: loading (slow)', '/admin?scenario=slow'],
    ['Dashboard: error', '/admin?scenario=error'],
    ['Dashboard: offline', '/admin?scenario=offline'],
    ['Inventory: booked-out product', '/admin/inventory?q=polki'],
    ['Inventory: 1,200 extra products', '/admin/inventory?scenario=bulk'],
    ['Inventory: add product, duplicate barcode on save', '/admin/inventory/new?scenario=conflict'],
    ['Inventory: product availability', '/admin/inventory/6603b000000000000000000b?tab=availability'],
    ['Inventory: labels', '/admin/inventory/labels'],
    ['Bookings: overdue', '/admin/bookings?due=overdue'],
    ['Staff', '/admin/staff'],
    ['Staff: empty', '/admin/staff?scenario=empty'],
    ['Staff: last-admin guard on save', '/admin/staff?scenario=conflict'],
    ['Settings: stale-version conflict on save', '/admin/settings?scenario=conflict'],
    ['Settings: error', '/admin/settings?scenario=error'],
  ] },
];

const FLAGS: { flag: MockFlag; label: string; description: string }[] = [
  { flag: 'slow', label: 'Slow network', description: '2.5 s per call' },
  { flag: 'network-error', label: 'Network error', description: 'Every call fails' },
  { flag: 'server-error', label: 'Server error', description: 'Every call returns 500' },
  { flag: 'needs-setup', label: 'No admin yet', description: 'Opens /setup' },
];

export function DevStateSwitcher() {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState<MockFlag[]>(pinnedMockFlags);
  const { session, refresh } = useSession();
  const router = useRouter();

  function toggle(flag: MockFlag, on: boolean) {
    const next = on ? [...pinned, flag] : pinned.filter((f) => f !== flag);
    setPinned(next);
    pinMockFlags(next);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-toast inline-flex min-h-target items-center gap-2 rounded-full border border-dashed border-line-strong bg-surface px-4 text-sm font-medium text-fg shadow-md outline-none hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <FlaskConical className="size-4" aria-hidden="true" />
        Dev states
      </button>
      <Drawer open={open} onOpenChange={setOpen} title="Dev states" description="Mock auth only. Not shipped in production builds.">
        <div className="flex flex-col gap-6 text-sm">
          <section className="flex flex-col gap-2">
            <h3 className="font-semibold text-fg">Session</h3>
            <p className="text-fg-secondary">{session ? `${session.user.name} · ${session.user.role} · ${session.user.email}` : 'Signed out'}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={!session} onClick={() => { mockControls.expireSession(); void refresh(); setOpen(false); }}>
                Expire session now
              </Button>
              <Button size="sm" variant="ghost" onClick={async () => { mockControls.reset(); (await import('@/services/mock/db')).resetMockDb(); router.refresh(); }}>
                Reset mock data
              </Button>
            </div>
          </section>

          <section className="flex flex-col gap-1">
            <h3 className="font-semibold text-fg">Seed accounts</h3>
            <p className="text-fg-secondary">Password for all: <code className="font-semibold text-fg">{MOCK_PASSWORD}</code></p>
            <ul className="text-fg-secondary">
              <li>owner@bridalvault.test · Admin</li>
              <li>staff@bridalvault.test · Staff</li>
              <li>former@bridalvault.test · deactivated (generic error)</li>
            </ul>
            <p className="text-fg-secondary">Setup code: <code className="font-semibold text-fg">{MOCK_SETUP_TOKEN}</code></p>
            <p className="text-fg-secondary">5 wrong passwords for one email locks it for 5 minutes.</p>
          </section>

          <section className="flex flex-col gap-1">
            <h3 className="font-semibold text-fg">Mock switches (pinned for this tab)</h3>
            {FLAGS.map((f) => (
              <Checkbox key={f.flag} label={f.label} description={f.description} checked={pinned.includes(f.flag)} onChange={(e) => toggle(f.flag, e.target.checked)} />
            ))}
            <p className="text-fg-subtle">Or add ?mock=slow,network-error to any URL.</p>
          </section>

          {STATES.map((group) => (
            <section key={group.screen} className="flex flex-col gap-1">
              <h3 className="font-semibold text-fg">{group.screen}</h3>
              <ul className="flex flex-col">
                {group.links.map(([label, href]) => (
                  <li key={href}>
                    <Link href={href} onClick={() => setOpen(false)} className={`${linkClass} inline-flex min-h-9 items-center font-normal`}>
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Drawer>
    </>
  );
}
