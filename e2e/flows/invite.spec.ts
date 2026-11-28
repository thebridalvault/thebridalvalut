import { api, expect, named, SEED, signIn, test } from '../support';

/*
 * An admin invites a new staff member; the invitee opens the link, sets a password and lands on
 * the register already signed in (their own password, so no forced change). The link works once.
 */
test('invite a staff member; they accept and sign straight in to the POS', async ({ browser }) => {
  const adminCtx = await browser.newContext();
  await signIn(adminCtx, 'admin');
  const admin = await adminCtx.newPage();
  await admin.goto('/admin/staff');
  await admin.getByRole('button', { name: 'Invite staff' }).click();
  const modal = admin.getByRole('dialog', { name: 'Invite staff' });
  await modal.getByLabel(named('Name')).fill('Isha Verma');
  await modal.getByLabel(named('Email')).fill('isha.e2e@bridalvault.test');
  await modal.getByLabel(named('Mobile number')).fill('+91 98200 55501');
  await modal.getByRole('button', { name: 'Send invite' }).click();
  const ready = admin.getByRole('dialog', { name: 'Invite ready for Isha Verma' });
  await expect(ready).toBeVisible();
  const link = await ready.getByLabel('Invite link').inputValue();
  expect(link).toMatch(/\/accept-invite\/[\w-]+$/);
  await ready.getByRole('button', { name: 'Done' }).click();

  const inviteeCtx = await browser.newContext();
  const invitee = await inviteeCtx.newPage();
  await invitee.goto(new URL(link).pathname);
  await expect(invitee.getByRole('heading', { name: 'Welcome to the team' })).toBeVisible();
  // The invite page shows the address masked (B2): a leaked link doesn't reveal whose it is.
  await expect(invitee.getByLabel(named('Email'))).toHaveValue(/^is•+@bridalvault\.test$/);
  await invitee.getByLabel(named('Password')).fill(SEED.newPassword);
  await invitee.getByLabel(named('Confirm password')).fill(SEED.newPassword);
  await invitee.getByRole('button', { name: 'Create my account' }).click();
  await expect(invitee).toHaveURL(/\/pos$/, { timeout: 30_000 });
  await expect(invitee.locator('[data-scan-input]')).toBeFocused();

  // Used once: the same link is refused now.
  const token = new URL(link).pathname.split('/').pop()!;
  const reuse = await api(invitee).get(`/api/invites/${token}?purpose=invite`);
  expect(reuse.status()).toBe(410);
  expect((await reuse.json()).error.code).toBe('INVITE_USED');

  // The admin's list shows them active.
  await admin.reload();
  await expect(admin.locator('tbody tr').filter({ hasText: 'Isha Verma' })).toContainText('Active');
  await Promise.all([adminCtx.close(), inviteeCtx.close()]);
});
