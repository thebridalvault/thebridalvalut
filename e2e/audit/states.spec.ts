import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page, Route } from '@playwright/test';
import { expect, openAs, pairKiosk, ROUTES, SEED, settle, signIn, test } from '../support';

/*
 * Screen-state sweep for docs/qa/state-audit.md, against the real backend (D-373). There are no
 * app mocks any more: the test itself shapes the network with page.route() before opening each
 * data screen, and checks the state the screen must show:
 *   L  loading   the screen's data requests are held for 3 s: a loading region (aria-busy) appears
 *   X  error     its data requests answer 500 (the error envelope): an error (role=alert) with Try again
 *   E  empty     its main list answers with no rows: an empty state (EmptyState or the screen's own copy)
 *   O  offline   after load, the network drops: the offline notice appears
 * Permission and conflict states have their own tests below.
 */

type Expect = {
  L?: boolean;
  X?: boolean;
  E?: boolean | string;
  O?: boolean | string;
  /** The request whose rows the E check empties (path prefix after /api/). */
  list?: string;
  /** E: also zero its numbers (a screen whose empty state reads counts, like the dashboard KPIs). */
  zero?: boolean;
  /** X: a shell request this screen loads as its own data (the register's POS settings). */
  failShell?: string;
};

/* What each screen must show. E as a string = the screen's own empty copy (not an EmptyState). */
const EXPECT: Record<string, Expect> = {
  'A-03': { L: true, X: true },
  'A-05': { L: true, X: true },
  'AD-01': { L: true, X: true, E: 'A quiet day', O: true, list: 'dashboard', zero: true },
  'AD-02': { L: true, X: true, E: true, O: true, list: 'products' },
  'AD-03': { L: true, X: true, O: true },
  'AD-04': { L: true, X: true, O: true },
  'AD-04e': { L: true, X: true, O: true },
  'AD-05': { L: true, X: true, O: true },
  'AD-06': { L: true, X: true, E: true, O: true, list: 'users' },
  'AD-08': { L: true, X: true, O: true },
  'AD-09': { L: true, X: true, E: true, O: true, list: 'reports/' },
  'AD-11': { L: true, X: true, E: true, O: true, list: 'bookings' },
  'AD-11d': { L: true, X: true, O: true },
  'AD-11i': { L: true, X: true, O: true },
  'AD-12': { L: true, X: true, E: true, O: true, list: 'customers' },
  'AD-12d': { L: true, X: true, O: true },
  'AD-13': { L: true, X: true, O: true },
  'P-01': { L: true, X: true, E: 'Scan or search to start', O: true, failShell: 'settings/pos' },
  'P-05': { L: true, X: true, E: true, O: true, list: 'orders' },
  'P-06': { L: true, X: true, E: true, O: true, list: 'bookings' },
  'P-07': { L: true, X: true, O: true },
  'P-07i': { L: true, X: true, O: true },
  'P-12': { L: true, X: true, O: true },
  'P-13': { L: true, X: true, E: true, O: true, list: 'customers' },
  'P-14': { L: true, X: true, O: true },
  'K-02': { O: 'offline' },
  'K-03': { L: true, X: true, E: true, O: 'offline', list: 'kiosk/catalogue' },
};

/*
 * Requests every screen needs to draw its shell (who is signed in, store formatting, the health
 * poll behind the offline banner): left alone so the L and X checks look at the screen's own data.
 */
const SHELL = /\/api\/(auth\/session|me$|settings\/(public|pos)|health|kiosk\/settings)(\?|$)/;

/*
 * Pages send their screen's first data with the HTML (D-381); this header turns that off so the
 * screen asks through the browser, where page.route() shapes the answer (src/server/page-data.ts).
 */
const noSeed = (page: Page) => page.setExtraHTTPHeaders({ 'x-tbv-seed': 'off' });

const apiPath = (route: Route) => new URL(route.request().url()).pathname.replace(/^\/api\//, '');

/** L: hold the screen's GETs for a while (the real answer follows). */
async function slowData(page: Page) {
  await page.route('**/api/**', async (route) => {
    if (route.request().method() !== 'GET' || SHELL.test(route.request().url())) return route.fallback();
    await new Promise((r) => setTimeout(r, 3000));
    await route.fallback();
  });
}

/** X: the screen's GETs fail with the server's error envelope. */
async function failData(page: Page, failShell?: string) {
  await page.route('**/api/**', (route) => {
    const own = failShell !== undefined && apiPath(route) === failShell;
    if (route.request().method() !== 'GET' || (SHELL.test(route.request().url()) && !own)) return route.fallback();
    return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'INTERNAL', message: 'Something went wrong on our side. Try again in a moment.' } }) });
  });
}

/** Every list in the answer emptied and every total zeroed (every number with `zero`): the same shape, no rows. */
function emptied(v: unknown, zero = false): unknown {
  if (Array.isArray(v)) return [];
  if (zero && typeof v === 'number') return 0;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'total' && typeof x === 'number' ? 0 : emptied(x, zero)]));
  return v;
}

/** E: the real answer for the screen's main list, with its rows taken out. */
async function emptyList(page: Page, list: string, zero = false) {
  await page.route('**/api/**', async (route) => {
    const path = apiPath(route);
    if (route.request().method() !== 'GET' || !(path === list || path.startsWith(list.endsWith('/') ? list : `${list}?`) || (list.endsWith('/') && path.startsWith(list)))) return route.fallback();
    const res = await route.fetch();
    return route.fulfill({ response: res, json: emptied(await res.json(), zero) });
  });
}

const report: Record<string, Record<string, unknown>> = {};
const note = (id: string, key: string, value: unknown) => ((report[id] ??= {})[key] = value);

test.afterAll(() => {
  mkdirSync('e2e/.reports', { recursive: true });
  writeFileSync(`e2e/.reports/states-${test.info().workerIndex}.json`, JSON.stringify(report, null, 2));
});

const OFFLINE_TEXT = /You’re offline|You're offline|offline for a moment|No connection/i;

/* Next's route announcer is a role=alert too; it never counts as an error state. */
const ALERT = '[role="alert"]:not(#__next-route-announcer__)';

async function hasRetry(page: Page) {
  return page.locator(ALERT).filter({ has: page.getByRole('button', { name: /Try again|Retry|Reload/i }) }).first().isVisible().catch(() => false);
}

for (const route of ROUTES.filter((r) => EXPECT[r.id])) {
  const want = EXPECT[route.id]!;
  test.describe(`${route.id} ${route.name}`, () => {
    if (want.L) {
      test('L loading', async ({ page }) => {
        await noSeed(page);
        await slowData(page);
        await openAs(page, route);
        const busy = page.locator('[aria-busy="true"]').first();
        await expect(busy).toBeAttached({ timeout: 5000 });
        note(route.id, 'L', true);
      });
    }
    if (want.X) {
      test('X error', async ({ page }) => {
        await noSeed(page);
        await failData(page, want.failShell);
        await openAs(page, route);
        await expect(page.locator(ALERT).first()).toBeVisible({ timeout: 15_000 });
        await expect.poll(() => hasRetry(page), { timeout: 5000, message: 'the error offers Try again' }).toBe(true);
        note(route.id, 'X', true);
      });
    }
    if (want.E) {
      test('E empty', async ({ page }) => {
        await noSeed(page);
        if (want.list) await emptyList(page, want.list, want.zero);
        await openAs(page, route);
        await settle(page, {});
        const empty = typeof want.E === 'string' ? page.getByText(want.E).first() : page.locator('[data-state="empty"]').first();
        await expect(empty).toBeVisible({ timeout: 15_000 });
        note(route.id, 'E', true);
      });
    }
    if (want.O) {
      test('O offline', async ({ page, context }) => {
        await openAs(page, route);
        await settle(page, route);
        await context.setOffline(true);
        await expect(page.getByText(OFFLINE_TEXT).first()).toBeVisible({ timeout: 10_000 });
        note(route.id, 'O', true);
        await context.setOffline(false);
      });
    }
  });
}

/* Permission denied: the proxy's rules (screen-inventory §0) and the 403 screen. */
test.describe('permission', () => {
  const adminOnly = ['/admin', '/admin/inventory', '/admin/inventory/new', '/admin/staff', '/admin/settings', '/admin/reports'];
  for (const path of adminOnly) {
    test(`staff → ${path} is denied`, async ({ page, context }) => {
      await signIn(context, 'staff');
      await page.goto(path);
      await expect(page).toHaveURL(/\/unauthorized/);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('link', { name: /register|home|Go to/i }).first()).toBeVisible();
    });
  }
  for (const path of ['/admin', '/pos', '/admin/bookings', '/pos/orders']) {
    test(`signed out → ${path} goes to sign-in and back`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path).replace(/%2F/g, '(%2F|/)')}`));
    });
  }
  test('kiosk without a paired device goes to pairing', async ({ page }) => {
    await page.goto('/kiosk/catalogue');
    await expect(page).toHaveURL(/\/kiosk\/pair/);
  });
  test('a paired kiosk opens the catalogue', async ({ page, context }) => {
    await pairKiosk(context);
    await page.goto('/kiosk/catalogue');
    await expect(page).toHaveURL(/\/kiosk\/catalogue/);
  });
  test('staff on a shared screen: admin-only actions are not offered', async ({ page, context }) => {
    await signIn(context, 'staff');
    await page.goto('/admin/bookings');
    await expect(page.locator('tbody tr').first()).toBeVisible();
    // The staff sidebar lists only the screens staff may open (D-140).
    const nav = page.locator('aside nav');
    await expect(nav.getByRole('link', { name: 'Inventory' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  });
});

/* Conflict: a save that answers 409 STALE_VERSION (someone else saved first). */
const stale = (what: string) => (route: Route) =>
  route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'STALE_VERSION', message: `Someone else changed ${what}. Reload to see their changes.` } }) });

test.describe('conflict', () => {
  test('AD-04e edit product: stale version is explained, nothing is overwritten', async ({ page }) => {
    const route = ROUTES.find((r) => r.id === 'AD-04e')!;
    await page.route(`**/api/products/${SEED.productId}`, (r) => (r.request().method() === 'PATCH' ? stale('this product')(r) : r.fallback()));
    await openAs(page, route);
    await settle(page, route);
    const name = page.getByLabel(/^Name/).first();
    await name.fill('Ruby Zardozi Bridal Lehenga (edited)');
    await page.getByRole('button', { name: /^Save/ }).first().click();
    await expect(page.locator(ALERT).filter({ hasText: /Someone else changed this product/i }).first()).toBeVisible();
  });
  test('AD-08 settings: stale version is explained', async ({ page }) => {
    const route = ROUTES.find((r) => r.id === 'AD-08')!;
    await page.route('**/api/settings', (r) => (r.request().method() === 'PATCH' ? stale('the settings')(r) : r.fallback()));
    await openAs(page, route);
    await settle(page, route);
    await page.getByLabel(/^Store name/).fill('The Bridal Vault Mumbai');
    await page.getByRole('button', { name: 'Save store profile' }).click();
    await expect(page.locator(ALERT).filter({ hasText: /Someone else changed the settings/i }).first()).toBeVisible();
  });
});

/* Offline inside an open dialog (P-08 to P-11): the confirm button turns off and says why (E11). */
test('P-09 return dialog: going offline disables Confirm with the reason', async ({ page, context }) => {
  await signIn(context, 'staff');
  await page.goto(`/pos/bookings/${SEED.bookingId}`);
  await page.getByRole('button', { name: /^Mark returned/ }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: /^Confirm return/ });
  await expect(confirm).toBeEnabled();
  await context.setOffline(true);
  await expect(confirm).toBeDisabled();
  await expect(confirm).toHaveAttribute('title', 'You’re offline. This needs a connection.');
  await context.setOffline(false);
  await expect(confirm).toBeEnabled();
});
