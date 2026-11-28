import { readFileSync } from 'node:fs';
import { test as base, expect, type APIResponse, type Browser, type BrowserContext, type Page } from '@playwright/test';
import type { Role } from '../src/lib/auth/types';

/*
 * Shared helpers for the Playwright suite (live backend, D-371). Seed ids, numbers and barcodes
 * come from scripts/seed/fixtures.ts (oid(kind, n): deterministic). Sign-ins are real: the `auth`
 * project (e2e/live/02-auth.setup.ts) signs each role in once, changes the first-sign-in password
 * and saves the session cookies here; a paired kiosk's device cookie is saved the same way.
 */

/*
 * Every context the suite opens, the default one and any a spec makes with browser.newContext(),
 * answers the dev server's Fast Refresh socket with a silent stub. The suite never edits code, and
 * another dev server writing in the same folder (a developer's `npm run dev`) would otherwise send
 * rebuild notices that reload the page under a test. Pages still compile on demand over plain HTTP;
 * a production build (staging) has no such socket.
 */
const HMR = /\/_next\/webpack-hmr/;
const muteHmr = (context: BrowserContext) => context.routeWebSocket(HMR, () => {});

export const test = base.extend<object, { browser: Browser }>({
  browser: [
    async ({ browser }, provide) => {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const context = await newContext(options);
        await muteHmr(context);
        return context;
      };
      await provide(browser);
    },
    { scope: 'worker' },
  ],
  context: async ({ context }, provide) => {
    await muteHmr(context);
    await provide(context);
  },
});
export { expect };

export const AUTH_DIR = 'e2e/.auth';

/** A field's label, with or without the "*" and " (required)" FormField adds to required fields. */
export const named = (label: string) => new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s*]*(\\(required\\))?\\s*$`);
export const AUTH_STATE = { admin: `${AUTH_DIR}/admin.json`, staff: `${AUTH_DIR}/staff.json`, device: `${AUTH_DIR}/device.json` } as const;

export const SEED = {
  /** The seed's password (scripts/e2e/run.ts sets it); a seeded user's first sign-in must replace it. */
  password: process.env.E2E_SEED_PASSWORD!,
  /** What the suite sets as the new password on each first sign-in. */
  newPassword: process.env.E2E_PASSWORD!,
  users: {
    admin: { id: '6601b0000000000000000001', name: 'Meera Krishnan', email: 'owner@bridalvault.test', role: 'admin' },
    staff: { id: '6601b0000000000000000003', name: 'Priya Sharma', email: 'staff@bridalvault.test', role: 'staff' },
    /** Signed in and then deactivated by e2e/flows/staff-disabled.spec.ts; no other spec uses it. */
    spare: { id: '6601b0000000000000000004', name: 'Farhan Qureshi', email: 'farhan@bridalvault.test', role: 'staff' },
  },
  productId: '6603b0000000000000000001',
  /** BK-…-000013, picked up, due back in a few days. The audit opens it; no flow changes it. */
  bookingId: '6606b000000000000000000d',
  /** Aditi Rao's booking: picked up 6 days ago for 4 days, so 3 days late on the day of the seed (flows/return). */
  lateBookingId: '6606b0000000000000000010',
  customerId: '6604b0000000000000000001',
  /** Customer 1, Aditi Rao. Live search needs the whole number (B4). */
  customerPhone: '9820123456',
  barcodes: { ivoryRental: 'TBV0100214', blushRental: 'TBV0100228', jhumkas: 'TBV0100284', potliSale: 'TBV0100354', rubyLehenga: 'TBV0100207' },
  productIds: { blush: '6603b0000000000000000004' },
} as const;

function savedCookies(file: string) {
  return (JSON.parse(readFileSync(file, 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] }).cookies;
}

/** Signs the context in with the session the `auth` project saved for this role. */
export async function signIn(context: BrowserContext, role: Role) {
  await context.addCookies(savedCookies(AUTH_STATE[role]));
}

/** The paired kiosk's device cookies (saved by the `auth` project after a real pairing). */
export async function pairKiosk(context: BrowserContext) {
  await context.addCookies(savedCookies(AUTH_STATE.device));
}

/**
 * Calls the API with the page's cookies, as the browser would: same Origin (the CSRF check), JSON.
 * Money-moving POSTs pass an Idempotency-Key.
 */
export function api(page: Page) {
  const origin = new URL(page.url().startsWith('http') ? page.url() : (process.env.E2E_BASE ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`)).origin;
  const headers = (extra: Record<string, string> = {}) => ({ Origin: origin, Accept: 'application/json', ...extra });
  return {
    origin,
    get: (path: string, opts: { maxRedirects?: number; headers?: Record<string, string> } = {}) => page.request.get(`${origin}${path}`, { headers: headers(opts.headers), maxRedirects: opts.maxRedirects }),
    post: (path: string, data?: unknown, opts: { idempotencyKey?: string } = {}) =>
      page.request.post(`${origin}${path}`, { data, headers: headers(opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}) }),
    patch: (path: string, data?: unknown) => page.request.patch(`${origin}${path}`, { data, headers: headers() }),
  };
}

export async function json<T = Record<string, unknown>>(res: APIResponse): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text().catch(() => '')}`).toBe(true);
  return (await res.json()) as T;
}

/**
 * "Confirm it’s you" (step-up, 5 minutes per session): types the password if the dialog opens.
 * Pass `required` when this session can't have stepped up yet (a fresh sign-in).
 */
export async function stepUp(page: Page, password: string, { required = false } = {}) {
  const dialog = page.getByRole('dialog', { name: 'Confirm it’s you' });
  if (!required && !(await dialog.waitFor({ timeout: 4000 }).then(() => true, () => false))) return false;
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(named('Password')).fill(password);
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog).toHaveCount(0);
  return true;
}

/** Signs in through the login form; returns where it landed. */
export async function signInWithForm(page: Page, email: string, password: string) {
  await page.goto('/login');
  // Visible ones only: coming from another sign-in page, the old form can still be mounted for a moment.
  await page.getByRole('textbox', { name: 'Email' }).filter({ visible: true }).fill(email);
  await page.getByLabel(named('Password')).filter({ visible: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).filter({ visible: true }).click();
}

/** The forced first-sign-in password change (D-343): /account/security?first=1 → the role's home. */
export async function changeFirstPassword(page: Page, current: string, next: string) {
  await expect(page).toHaveURL(/\/account\/security\?first=1/);
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
  await page.getByLabel(named('Password you signed in with')).fill(current);
  await page.getByLabel(named('New password')).fill(next);
  await page.getByLabel(named('Confirm new password')).fill(next);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  // Then the role's home, which may still be compiling on a cold dev server.
  await expect(page).not.toHaveURL(/\/account\/security/, { timeout: 60_000 });
}

export type Area = 'auth' | 'admin' | 'pos' | 'kiosk' | 'system';

export interface RouteDef {
  /** Screen id from docs/01-analysis/screen-inventory.md. */
  id: string;
  name: string;
  path: string;
  area: Area;
  /** Who opens it in the audit. */
  as: Role | 'device' | 'public';
  /** A selector that is on the screen once its data has loaded. */
  ready?: string;
}

const { productId: P, bookingId: B, customerId: C } = SEED;

/** Every routed screen in screen-inventory.md (dialogs and layers are opened by the flow specs). */
export const ROUTES: RouteDef[] = [
  { id: 'A-01', name: 'Login', path: '/login', area: 'auth', as: 'public', ready: 'form' },
  { id: 'A-02', name: 'First-run setup', path: '/setup', area: 'auth', as: 'public' },
  { id: 'A-03', name: 'Accept invite', path: '/accept-invite/invite-valid', area: 'auth', as: 'public', ready: 'form' },
  { id: 'A-04', name: 'Forgot password', path: '/forgot-password', area: 'auth', as: 'public', ready: 'form' },
  { id: 'A-05', name: 'Reset password', path: '/reset-password/reset-valid', area: 'auth', as: 'public' },
  { id: 'A-06', name: 'How to get access', path: '/signup', area: 'auth', as: 'public' },
  { id: 'S-01', name: 'Access denied', path: '/unauthorized', area: 'system', as: 'staff' },
  { id: 'S-02', name: 'Not found', path: '/no-such-page', area: 'system', as: 'public' },
  { id: 'AD-01', name: 'Dashboard', path: '/admin', area: 'admin', as: 'admin', ready: 'main h2' },
  { id: 'AD-02', name: 'Inventory', path: '/admin/inventory', area: 'admin', as: 'admin', ready: 'tbody tr' },
  { id: 'AD-03', name: 'New product', path: '/admin/inventory/new', area: 'admin', as: 'admin', ready: 'form' },
  { id: 'AD-04', name: 'Product detail', path: `/admin/inventory/${P}`, area: 'admin', as: 'admin', ready: '[role="tablist"]' },
  { id: 'AD-04e', name: 'Edit product', path: `/admin/inventory/${P}/edit`, area: 'admin', as: 'admin', ready: 'form' },
  { id: 'AD-05', name: 'Labels', path: `/admin/inventory/labels?ids=${P}`, area: 'admin', as: 'admin' },
  { id: 'AD-06', name: 'Staff', path: '/admin/staff', area: 'admin', as: 'admin', ready: 'tbody tr' },
  { id: 'AD-08', name: 'Settings', path: '/admin/settings', area: 'admin', as: 'admin', ready: 'form' },
  { id: 'AD-09', name: 'Reports', path: '/admin/reports', area: 'admin', as: 'admin', ready: '[role="tabpanel"]' },
  { id: 'AD-11', name: 'Bookings', path: '/admin/bookings', area: 'admin', as: 'admin', ready: 'tbody tr' },
  { id: 'AD-11d', name: 'Booking detail', path: `/admin/bookings/${B}`, area: 'admin', as: 'admin', ready: 'main h1' },
  { id: 'AD-11i', name: 'Booking invoice', path: `/admin/bookings/${B}/invoice`, area: 'admin', as: 'admin', ready: '[data-print-ready]' },
  { id: 'AD-12', name: 'Customers', path: '/admin/customers', area: 'admin', as: 'admin', ready: 'tbody tr' },
  { id: 'AD-12d', name: 'Customer profile', path: `/admin/customers/${C}`, area: 'admin', as: 'admin', ready: 'main h1' },
  { id: 'AC-01', name: 'Sign-in and security', path: '/account/security', area: 'admin', as: 'admin', ready: 'main h2' },
  { id: 'AD-13', name: 'Email preview', path: '/admin/settings/emails/booking-confirmation', area: 'admin', as: 'admin', ready: 'iframe' },
  { id: 'P-01', name: 'Register', path: '/pos', area: 'pos', as: 'staff', ready: '[data-scan-input]' },
  { id: 'P-05', name: 'Orders', path: '/pos/orders', area: 'pos', as: 'staff', ready: 'tbody tr' },
  { id: 'P-06', name: 'Bookings (POS)', path: '/pos/bookings', area: 'pos', as: 'staff', ready: 'tbody tr' },
  { id: 'P-07', name: 'Booking detail (POS)', path: `/pos/bookings/${B}`, area: 'pos', as: 'staff', ready: 'main h1' },
  { id: 'P-07i', name: 'Booking invoice (POS)', path: `/pos/bookings/${B}/invoice`, area: 'pos', as: 'staff', ready: '[data-print-ready]' },
  { id: 'P-12', name: 'Rental calendar', path: '/pos/calendar', area: 'pos', as: 'staff', ready: 'table' },
  { id: 'P-13', name: 'Customers (POS)', path: '/pos/customers', area: 'pos', as: 'staff', ready: 'tbody tr' },
  { id: 'P-14', name: 'Customer detail (POS)', path: `/pos/customers/${C}`, area: 'pos', as: 'staff', ready: 'main h1' },
  { id: 'AC-01s', name: 'Sign-in and security (POS)', path: '/account/security', area: 'pos', as: 'staff', ready: 'main h2' },
  { id: 'K-01', name: 'Pair device', path: '/kiosk/pair', area: 'kiosk', as: 'public' },
  { id: 'K-02', name: 'Attract', path: '/kiosk', area: 'kiosk', as: 'device' },
  { id: 'K-03', name: 'Catalogue', path: '/kiosk/catalogue', area: 'kiosk', as: 'device', ready: '[data-kiosk-card], article' },
  { id: 'E-OFF', name: 'Offline page', path: '/offline', area: 'system', as: 'public' },
  { id: 'E-MNT', name: 'Maintenance page', path: '/maintenance', area: 'system', as: 'public' },
];

/** Signs the page in as the route's caller and opens it. Stub any API answers (page.route) before calling. */
export async function openAs(page: Page, route: Pick<RouteDef, 'path' | 'as'>) {
  const ctx = page.context();
  if (route.as === 'admin' || route.as === 'staff') await signIn(ctx, route.as);
  if (route.as === 'device') await pairKiosk(ctx);
  await page.goto(route.path);
}

/** Waits until the screen's data is on it (or the network settles when there is no marker). */
export async function settle(page: Page, route: Pick<RouteDef, 'ready'>) {
  if (route.ready) await page.locator(route.ready).first().waitFor({ state: 'attached', timeout: 15_000 }).catch(() => {});
  await page.waitForLoadState('networkidle').catch(() => {});
  // Skeletons go when data lands; give the last commit a frame.
  await page.waitForTimeout(150);
}

/** Presses Tab until `match` is focused; fails if it can't be reached in `max` presses (keyboard-only proof). */
export interface Focused {
  tag: string;
  text: string;
  /** aria-label, else the text of its <label>. */
  label: string;
  role: string;
  id: string;
  day: string | null;
}

export async function focused(page: Page): Promise<Focused> {
  return page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    const labelled = (a as HTMLInputElement | null)?.labels?.[0]?.textContent ?? '';
    return {
      tag: a?.tagName ?? '',
      text: (a?.innerText ?? a?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      label: (a?.getAttribute('aria-label') ?? labelled).replace(/\s+/g, ' ').trim(),
      role: a?.getAttribute('role') ?? '',
      id: a?.id ?? '',
      day: a?.getAttribute('data-day') ?? null,
    };
  });
}

export async function tabTo(page: Page, match: (el: Focused) => boolean, { max = 60, shift = false, what = 'target' } = {}) {
  for (let i = 0; i < max; i++) {
    const el = await focused(page);
    if (match(el)) return;
    await page.keyboard.press(shift ? 'Shift+Tab' : 'Tab');
  }
  throw new Error(`Keyboard: couldn't Tab to ${what} in ${max} presses`);
}

/** An arrow key in the date grid: focus moves on the next frame, so wait for the new day. */
export async function moveDay(page: Page, key: 'ArrowRight' | 'ArrowLeft' | 'ArrowUp' | 'ArrowDown') {
  const before = await page.evaluate(() => document.activeElement?.getAttribute('data-day'));
  await page.keyboard.press(key);
  await page.waitForFunction((b) => document.activeElement?.getAttribute('data-day') !== b, before);
  return focused(page);
}

/**
 * A keyboard-wedge scanner: characters 5 ms apart, then Enter. Sent through the browser's real
 * input path (CDP Input.dispatchKeyEvent) with explicit timestamps, as the OS stamps a hardware
 * scanner's keys: a busy test machine can't stretch the gaps (the register reads event.timeStamp, D-211).
 */
export async function scan(page: Page, code: string) {
  const cdp = await page.context().newCDPSession(page);
  const t0 = Date.now() / 1000;
  const keys = [...code].map((ch) => ({ key: ch, text: ch, code: '' })).concat({ key: 'Enter', text: '\r', code: 'Enter' });
  for (const [i, k] of keys.entries()) {
    const timestamp = t0 + i * 0.005;
    const enter = k.key === 'Enter' ? { windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 } : {};
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k.key, code: k.code, text: k.text, unmodifiedText: k.text, timestamp, ...enter });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, timestamp: timestamp + 0.001, ...enter });
  }
  await cdp.detach();
}

/** Console errors a screen shouldn't produce (expected 4xx answers from the API are fine). */
export function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => {
    const url = m.location()?.url ?? '';
    if (m.type() === 'error' && !(/status of 4\d\d/.test(m.text()) && url.includes('/api/'))) problems.push(m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  return {
    problems,
    expectClean: () => expect(problems, problems.join('\n')).toEqual([]),
  };
}
