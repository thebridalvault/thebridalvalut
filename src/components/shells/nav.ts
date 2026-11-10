import type { LucideIcon } from 'lucide-react';
import { CalendarCheck, CalendarDays, ChartColumn, LayoutDashboard, Package, Receipt, ScanBarcode, Settings, UserRound, Users } from 'lucide-react';
import type { Role } from '@/lib/auth/types';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Roles that see this item (RoleGate). Omitted = everyone who can open the shell. */
  roles?: Role[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/*
 * Routes from screen-inventory.md §2 (D-73). "Inventory" is AD-02 at /admin/inventory (D-111);
 * its new, detail, edit and labels pages (AD-03 to AD-05) live under it, so the item stays
 * active there. Kiosk devices (AD-07) and Audit log (AD-10) join the nav when built.
 * Staff see Bookings and Customers only (D-140).
 */
export const ADMIN_NAV: NavGroup[] = [
  { label: 'Operations', items: [
    { href: '/admin', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin'] },
    { href: '/admin/inventory', label: 'Inventory', icon: Package, roles: ['admin'] },
    { href: '/admin/bookings', label: 'Bookings', icon: CalendarCheck },
    { href: '/admin/customers', label: 'Customers', icon: UserRound },
    { href: '/admin/reports', label: 'Reports', icon: ChartColumn, roles: ['admin'] },
  ] },
  { label: 'Administration', items: [
    { href: '/admin/staff', label: 'Staff', icon: Users, roles: ['admin'] },
    { href: '/admin/settings', label: 'Settings', icon: Settings, roles: ['admin'] },
  ] },
];

export const POS_NAV: NavItem[] = [
  { href: '/pos', label: 'Register', icon: ScanBarcode },
  { href: '/pos/orders', label: 'Orders', icon: Receipt },
  // D-140: bookings and customers are one set of screens, under /admin, open to Staff.
  { href: '/admin/bookings', label: 'Bookings', icon: CalendarCheck },
  { href: '/admin/bookings?view=timeline', label: 'Calendar', icon: CalendarDays },
  { href: '/admin/customers', label: 'Customers', icon: UserRound },
];

/** The nav item that owns `pathname`: the longest href that is a prefix of it. */
export function activeHref(pathname: string, hrefs: string[]): string | undefined {
  return hrefs
    .filter((h) => pathname === h || pathname.startsWith(`${h}/`))
    .sort((a, b) => b.length - a.length)[0];
}
