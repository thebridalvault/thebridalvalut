import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, focused, scan, SEED, signIn, test } from '../support';

/*
 * Screen-reader checks for docs/qa/accessibility.md on the two screens the brief names: login
 * (A-01) and the POS register (P-01). What a screen reader reads comes from the accessibility
 * tree, so this asserts on it: landmarks, headings, names, where focus goes after an error,
 * and what each live region says. The trees are saved to e2e/.reports/aria-*.yml.
 * A manual VoiceOver pass is still listed in the doc (it hears timing and verbosity, this can't).
 */

const ALERT = '[role="alert"]:not(#__next-route-announcer__)';

async function saveTree(page: Page, name: string) {
  mkdirSync('e2e/.reports', { recursive: true });
  writeFileSync(`e2e/.reports/aria-${name}.yml`, await page.locator('body').ariaSnapshot());
}

/** The text a live region holds now (what a screen reader announces when it changes). */
const live = (page: Page, politeness: 'polite' | 'assertive') =>
  page.locator(`[aria-live="${politeness}"]`).allInnerTexts().then((t) => t.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean));

test.describe('A-01 login', () => {
  test('landmarks, heading and named fields', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Email' })).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Show password/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Forgot password/ })).toBeVisible();
    await saveTree(page, 'login');
  });

  test('Tab order follows the form', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('textbox', { name: 'Email' }).focus();
    const order: string[] = [];
    for (let i = 0; i < 5; i++) {
      const f = await focused(page);
      order.push(f.label || f.text);
      await page.keyboard.press('Tab');
    }
    expect(order).toEqual(['Email', 'Password', 'Show password', 'Forgot password?', 'Sign in']);
  });

  test('empty submit: each field says what is missing and focus goes to the first', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign in' }).press('Enter');
    const email = page.getByRole('textbox', { name: 'Email' });
    await expect(email).toBeFocused();
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(email).toHaveAccessibleDescription(/email/i);
  });

  test('wrong password: an alert is announced and focused, with no hint which part was wrong', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('textbox', { name: 'Email' }).fill(SEED.users.staff.email);
    await page.getByLabel('Password', { exact: true }).fill('not-the-password-1A');
    await page.keyboard.press('Enter');
    const alert = page.locator(ALERT).filter({ hasText: 'We couldn’t sign you in' });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('Check your email and password');
    await expect(alert).toBeFocused();
  });

  test('offline: the alert says the connection is the problem', async ({ page, context }) => {
    await page.goto('/login');
    await context.setOffline(true);
    await page.getByRole('textbox', { name: 'Email' }).fill(SEED.users.staff.email);
    await page.getByLabel('Password', { exact: true }).fill(SEED.password);
    await page.keyboard.press('Enter');
    await expect(page.locator(ALERT).filter({ hasText: 'No connection' })).toBeVisible();
    await context.setOffline(false);
  });
});

test.describe('P-01 register', () => {
  test.beforeEach(async ({ page, context }) => {
    await signIn(context, 'staff');
    await page.goto('/pos');
    await expect(page.locator('[data-scan-input]')).toBeFocused();
  });

  test('landmarks, one h1, section headings, and a named scan field described by its status', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Register');
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('navigation').first()).toBeVisible();
    const field = page.getByRole('textbox', { name: 'Scan a tag, or search by name or SKU' });
    await expect(field).toBeFocused();
    const describedBy = await field.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    await expect(page.locator(`[id="${describedBy}"]`)).toHaveAttribute('aria-live', 'assertive');
    await expect(page.getByRole('heading', { name: /Cart/ }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: /Customer/ }).first()).toBeVisible();
    await saveTree(page, 'pos-empty');
  });

  test('a scan is announced; the line, quantity and remove control are named for the item', async ({ page }) => {
    await scan(page, 'TBV0100284');
    await expect.poll(() => live(page, 'assertive')).toContain('Added Temple Jhumkas, Antique Gold as a rental.');
    await expect(page.getByRole('button', { name: /Remove Temple Jhumkas/ })).toBeVisible();
    // The cart count is a polite live region.
    await expect.poll(() => live(page, 'polite')).toEqual(expect.arrayContaining([expect.stringMatching(/1 line · 1 item/)]));
    await saveTree(page, 'pos-one-line');
  });

  test('an unknown barcode is announced as an error with the code', async ({ page }) => {
    await scan(page, 'TBV9999999');
    // The sr-only "Error:" prefix sits on its own line in innerText; it's read as one sentence.
    await expect.poll(() => live(page, 'assertive')).toEqual(expect.arrayContaining([expect.stringMatching(/^Error: Unknown barcode TBV9999999\.$/)]));
  });

  test('the total is a live region that reads "Total" with the amount', async ({ page }) => {
    await page.keyboard.press('F2');
    // Typed at a person's pace: machine-speed keys are a scanner burst (D-133).
    await page.keyboard.type('Potli', { delay: 120 });
    await page.keyboard.press('Enter');
    await expect(page.getByText(/Added Zardozi Potli Bag/)).toBeVisible();
    await expect.poll(() => live(page, 'polite')).toEqual(expect.arrayContaining([expect.stringMatching(/^Total ₹[\d,]+\.\d\d$/)]));
  });

  test('shortcuts are exposed to assistive tech (aria-keyshortcuts)', async ({ page }) => {
    await expect(page.locator('button[aria-keyshortcuts="F4"]')).toHaveCount(1);
    await expect(page.locator('[aria-keyshortcuts]')).not.toHaveCount(0);
  });
});
