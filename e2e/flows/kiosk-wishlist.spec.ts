import { api, expect, json, named, SEED, signIn, stepUp, test } from '../support';

/*
 * Kiosk → POS (K-05, P-02). An admin adds a kiosk and reads out its pairing code; the tablet pairs.
 * A customer hearts two items, leaves her name and number and sends the list. At the register,
 * F9 opens the kiosk lists; "Open and bill" puts both lines in the cart, in the modes she chose,
 * with her customer record attached (her number is on file).
 */
test('a kiosk wishlist is sent from a paired tablet and billed at the POS', async ({ browser }) => {
  // Admin › Kiosk devices › Add kiosk (step-up) → the 8-digit code.
  const adminCtx = await browser.newContext();
  await signIn(adminCtx, 'admin');
  const admin = await adminCtx.newPage();
  await admin.goto('/admin/devices');
  await admin.getByRole('button', { name: 'Add kiosk' }).first().click();
  await admin.getByRole('dialog').getByLabel(named('Name')).fill('Front window tablet');
  await admin.getByRole('button', { name: 'Get pairing code' }).click();
  await stepUp(admin, SEED.newPassword);
  const codeLabel = await admin.getByLabel(/^Code( \d){8}$/).getAttribute('aria-label');
  const code = codeLabel!.replace(/\D/g, '');
  expect(code).toHaveLength(8);
  await adminCtx.close();

  // The tablet pairs: the code tapped on the keypad, then the tick.
  const tabletCtx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  const tablet = await tabletCtx.newPage();
  await tablet.goto('/kiosk/pair');
  for (const digit of code) await tablet.getByRole('button', { name: digit, exact: true }).click();
  await expect(tablet.getByRole('img', { name: '8 of 8 digits entered' })).toBeVisible();
  await tablet.getByRole('button', { name: 'Pair this kiosk' }).click();
  await expect(tablet).toHaveURL(/\/kiosk$/, { timeout: 30_000 });

  // Two items: one rent-only, one sale-only (no "Rent or buy?" question).
  await tablet.goto('/kiosk/catalogue');
  const search = tablet.getByLabel('Search the catalogue');
  for (const name of ['Polki Choker Set', 'Zardozi Potli Bag']) {
    await search.fill(name);
    await tablet.getByRole('button', { name: `Add ${name} to your wishlist` }).first().click();
    await expect(tablet.getByRole('button', { name: `Remove ${name} from your wishlist` }).first()).toBeVisible();
  }
  await tablet.getByRole('button', { name: /^Wishlist 2 items/ }).click();
  await tablet.getByLabel(named('Your name')).fill('Aditi Rao');
  await tablet.getByLabel(named('Mobile number')).fill(SEED.customerPhone);
  await tablet.getByRole('button', { name: 'Send to staff' }).click();
  await expect(tablet).toHaveURL(/\/kiosk\/wishlist\/[A-Z0-9]{6}$/, { timeout: 60_000 });
  const listCode = tablet.url().split('/').pop()!;
  await tabletCtx.close();

  // The register: F9 → this list → Open and bill.
  const tillCtx = await browser.newContext();
  await signIn(tillCtx, 'staff');
  const till = await tillCtx.newPage();
  await till.goto('/pos');
  await expect(till.locator('[data-scan-input]')).toBeFocused();
  await till.keyboard.press('F9');
  const queue = till.getByRole('list', { name: 'Kiosk lists, first sent first' });
  // The queue shows who sent it and a masked number, never the code (that stays with the customer).
  const entry = queue.getByRole('listitem').filter({ hasText: 'Aditi Rao' }).filter({ hasText: '•••• 3456' });
  await entry.getByRole('button', { name: 'Open and bill' }).click();

  const cart = till.locator('article');
  await expect(cart.filter({ hasText: 'Polki Choker Set' })).toHaveCount(1);
  await expect(cart.filter({ hasText: 'Zardozi Potli Bag' })).toHaveCount(1);
  await expect(till.locator('section[aria-labelledby="customer-heading"]')).toContainText('Aditi Rao');
  // Opening it claimed it, so a second till can't bill it too.
  const { wishlist } = await json<{ wishlist: { status: string } }>(await api(till).get(`/api/wishlists/${listCode}`));
  expect(wishlist.status).toBe('claimed');
  await tillCtx.close();
});
