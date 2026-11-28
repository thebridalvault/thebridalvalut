import { api, expect, named, SEED, test } from '../support';

/*
 * Bootstrap (runs first, on the empty database): the first Admin is created through /setup with
 * SETUP_TOKEN, exactly as on a new production store (go-live checklist step 1). Afterwards setup
 * is closed for good: the status says so and a second attempt is refused. The seed project then
 * replaces this database with the seed data.
 */
test('first-run setup creates the store and the first admin, then closes', async ({ page }) => {
  const token = process.env.SETUP_TOKEN!;
  await page.goto('/setup');
  // The run's first page: on a cold dev server it compiles first.
  await expect(page.getByLabel(named('Setup code'))).toBeVisible({ timeout: 90_000 });

  // A wrong code is refused on the field.
  await page.getByLabel(named('Setup code')).fill(`${token.slice(0, -4)}xxxx`);
  await page.getByLabel(named('Store name')).fill('The Bridal Vault');
  await page.getByLabel(named('Your name')).fill('Founding Admin');
  await page.getByLabel(named('Email')).fill('founder@e2e.test');
  await page.getByLabel(named('Password')).fill(SEED.newPassword);
  await page.getByLabel(named('Confirm password')).fill(SEED.newPassword);
  await page.getByRole('button', { name: 'Create store and admin' }).click();
  await expect(page.getByText('That setup code isn’t right.')).toBeVisible();

  await page.getByLabel(named('Setup code')).fill(token);
  await page.getByRole('button', { name: 'Create store and admin' }).click();
  // Signed straight in; setup chose its own password, so no forced change.
  await expect(page).toHaveURL(/\/admin$/, { timeout: 30_000 });

  const status = await api(page).get('/api/setup/status');
  expect(await status.json()).toMatchObject({ needsSetup: false });
  const again = await api(page).post('/api/setup', { setupToken: token, storeName: 'Again', name: 'Second Admin', email: 'second@e2e.test', password: SEED.newPassword, confirm: SEED.newPassword });
  expect(again.ok()).toBe(false);
  expect((await again.json()).error.code).toBe('SETUP_NOT_AVAILABLE');
});
