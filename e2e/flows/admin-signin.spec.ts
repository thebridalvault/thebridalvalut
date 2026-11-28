import { expect, named, SEED, signInWithForm, stepUp, test } from '../support';

/*
 * Admin sign-in (password only: two-step sign-in was removed, D-343; go-live keeps that, D-376).
 * A wrong password says nothing about which part was wrong; the right one opens the dashboard.
 * A sensitive action (inviting another Admin) asks for the password again first (step-up).
 */
test('admin signs in with the password; a sensitive action asks for it again', async ({ page }) => {
  await signInWithForm(page, SEED.users.admin.email, 'Not-the-password-1!');
  await expect(page.getByText('We couldn’t sign you in')).toBeVisible();
  await expect(page.getByText('Check your email and password and try again.')).toBeVisible();
  await expect(page.getByLabel(named('Password'))).toHaveValue('');

  await signInWithForm(page, SEED.users.admin.email, SEED.newPassword);
  await expect(page).toHaveURL(/\/admin$/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // A fresh session has never stepped up, so inviting an Admin must ask.
  await page.goto('/admin/staff');
  await page.getByRole('button', { name: 'Invite staff' }).click();
  const modal = page.getByRole('dialog', { name: 'Invite staff' });
  await modal.getByLabel(named('Name')).fill('Second Owner');
  await modal.getByLabel(named('Email')).fill('owner2.e2e@bridalvault.test');
  await modal.getByLabel(named('Mobile number')).fill('+91 98200 55502');
  await modal.getByRole('radio', { name: 'Admin' }).check();
  await modal.getByRole('button', { name: 'Send invite' }).click();
  await stepUp(page, SEED.newPassword, { required: true });
  await expect(page.getByRole('dialog', { name: 'Invite ready for Second Owner' })).toBeVisible();
});
