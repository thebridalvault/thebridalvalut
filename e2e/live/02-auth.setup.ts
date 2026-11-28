import { mkdirSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';
import { api, AUTH_DIR, AUTH_STATE, changeFirstPassword, expect, json, SEED, signInWithForm, test } from '../support';

/*
 * Real sign-ins for the rest of the suite. Each seeded user's first sign-in must set a new
 * password (D-343) before anything else works; this does it through the form and saves the
 * session. Against a staging database that a previous run already changed, the new password
 * signs straight in. Then a kiosk is paired for real (Admin › Kiosk devices code → /api/devices/pair)
 * and its device cookie saved. Then every screen and API the flows and the audit open is visited
 * once, so the dev server has compiled them before any test waits on one (first compiles take seconds).
 */

test.describe.configure({ mode: 'serial' });
test.setTimeout(600_000);
mkdirSync(AUTH_DIR, { recursive: true });

const { productId: P, bookingId: B, customerId: C } = SEED;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** Opens each path and lets its data requests finish (which compiles the API routes they call too). */
async function warm(page: Page, paths: string[]) {
  for (const path of paths) {
    await page.goto(path);
    await page.waitForLoadState('networkidle').catch(() => {});
  }
}

async function signInRole(browser: Browser, role: 'admin' | 'staff', paths: string[]) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const { email } = SEED.users[role];
  await signInWithForm(page, email, SEED.password);
  const landed = await Promise.race([
    page.waitForURL(/\/account\/security\?first=1/).then(() => 'first' as const),
    page.getByText('We couldn’t sign you in').waitFor().then(() => 'refused' as const),
  ]);
  if (landed === 'first') await changeFirstPassword(page, SEED.password, SEED.newPassword);
  else await signInWithForm(page, email, SEED.newPassword);
  await expect(page).toHaveURL(role === 'admin' ? /\/admin$/ : /\/pos$/, { timeout: 30_000 });
  await context.storageState({ path: AUTH_STATE[role] });
  await warm(page, paths);
  return { context, page };
}

test('staff signs in (first sign-in changes the password)', async ({ browser }) => {
  const { context, page } = await signInRole(browser, 'staff', ['/pos/bookings', `/pos/bookings/${B}`, `/pos/bookings/${B}/invoice`, '/pos/orders', '/pos/customers', `/pos/customers/${C}`, '/pos/calendar', '/pos']);
  // What the register calls as items go in the cart (barcode, dates, the check, customers, kiosk lists).
  const staff = api(page);
  for (const path of [`/api/products/by-barcode/${SEED.barcodes.ivoryRental}`, `/api/products/${P}/availability?from=${day(0)}&to=${day(60)}`, '/api/wishlists?status=open', `/api/products?q=Lehenga`]) await staff.get(path);
  await staff.post('/api/availability/check', { lines: [{ type: 'rental', productId: P, qty: 1, startDate: day(200), endDate: day(201) }] });
  await staff.post('/api/customers/search', { q: SEED.customerPhone });
  await context.close();
});

test('admin signs in, and a kiosk is paired', async ({ browser }) => {
  const { context, page } = await signInRole(browser, 'admin', [
    '/admin/inventory',
    '/admin/inventory/new',
    `/admin/inventory/${P}`,
    `/admin/inventory/${P}/edit`,
    `/admin/inventory/labels?ids=${P}`,
    '/admin/bookings',
    `/admin/bookings/${B}`,
    `/admin/bookings/${B}/invoice`,
    '/admin/customers',
    `/admin/customers/${C}`,
    '/admin/staff',
    '/admin/devices',
    '/admin/settings',
    '/admin/settings/emails/booking-confirmation',
    '/admin/reports',
    '/account/security',
    '/admin',
  ]);
  const admin = api(page);
  await json(await admin.post('/api/auth/step-up', { password: SEED.newPassword }));
  const { pairingCode } = await json<{ pairingCode: string }>(await admin.post('/api/devices', { name: 'E2E tablet' }));
  await context.close();

  const tablet = await browser.newContext();
  const kiosk = await tablet.newPage();
  await kiosk.goto('/kiosk/pair');
  await json(await api(kiosk).post('/api/devices/pair', { code: pairingCode }));
  await kiosk.goto('/kiosk/catalogue');
  await expect(kiosk).toHaveURL(/\/kiosk\/catalogue/);
  await tablet.storageState({ path: AUTH_STATE.device });
  await warm(kiosk, ['/kiosk', '/kiosk/catalogue?q=Polki', '/kiosk/wishlist/AAAAAA']);
  await tablet.close();
});

test('the signed-out screens are compiled', async ({ page }) => {
  await warm(page, ['/accept-invite/invite-valid', '/reset-password/reset-valid', '/forgot-password', '/signup', '/setup', '/kiosk/pair', '/unauthorized', '/offline', '/login']);
});
