import { api, changeFirstPassword, expect, json, SEED, signIn, signInWithForm, stepUp, test } from '../support';

/*
 * A staff member deactivated while signed in is signed out on their next request: the session
 * is re-checked against the database on every call (D-265), the POS shows "Your session has
 * ended", and signing in again is refused. Uses the spare seeded staff account only.
 */
test('staff deactivated mid-session is signed out at once and cannot sign back in', async ({ browser }) => {
  const { spare } = SEED.users;
  const staffCtx = await browser.newContext();
  const staff = await staffCtx.newPage();
  await signInWithForm(staff, spare.email, SEED.password);
  await changeFirstPassword(staff, SEED.password, SEED.newPassword);
  await expect(staff).toHaveURL(/\/pos$/);
  await expect(staff.locator('[data-scan-input]')).toBeFocused();

  const adminCtx = await browser.newContext();
  await signIn(adminCtx, 'admin');
  const admin = await adminCtx.newPage();
  await admin.goto('/admin/staff');
  await admin.getByRole('button', { name: `Actions for ${spare.name}` }).click();
  await admin.getByRole('menuitem', { name: /^Deactivate/ }).click();
  const confirm = admin.getByRole('dialog', { name: `Deactivate ${spare.name}?` });
  await confirm.getByRole('button', { name: 'Deactivate Farhan' }).click();
  await stepUp(admin, SEED.newPassword);
  await expect(confirm).toHaveCount(0);
  // Deactivated people sort after the active ones (page 2 of the list), so ask the API.
  await expect
    .poll(async () => (await json<{ items: { id: string; status: string }[] }>(await api(admin).get('/api/users?status=deactivated&pageSize=50'))).items.some((u) => u.id === spare.id))
    .toBe(true);

  // The staff member's next action reaches the server and ends the session.
  await staff.goto('/pos/bookings');
  await expect(staff).toHaveURL(/\/login\?.*reason=session-expired/);

  await signInWithForm(staff, spare.email, SEED.newPassword);
  await expect(staff.getByText('We couldn’t sign you in')).toBeVisible();
  await expect(staff).toHaveURL(/\/login/);
  await Promise.all([staffCtx.close(), adminCtx.close()]);
});

test('an open POS screen shows "Your session has ended" when the session is revoked', async ({ browser }) => {
  // Same rule without a page load: the client's next API call answers 401 and the modal opens.
  // Its own session (not the shared one other specs reuse).
  const staffCtx = await browser.newContext();
  const staff = await staffCtx.newPage();
  await signInWithForm(staff, SEED.users.staff.email, SEED.newPassword);
  await expect(staff).toHaveURL(/\/pos$/, { timeout: 30_000 });
  await expect(staff.locator('[data-scan-input]')).toBeFocused();
  const cookies = await staffCtx.cookies();
  // End this session from another tab holding the same cookie: the server revokes it.
  const other = await browser.newContext();
  await other.addCookies(cookies);
  const otherPage = await other.newPage();
  await otherPage.goto('/pos');
  await otherPage.request.post(new URL('/api/auth/signout', otherPage.url()).toString(), { headers: { Origin: new URL(otherPage.url()).origin } });
  await other.close();

  await staff.keyboard.press('F2');
  await staff.keyboard.type('Lehenga');
  await expect(staff.getByRole('dialog', { name: 'Your session has ended' })).toBeVisible({ timeout: 45_000 });
  await expect(staff.getByRole('button', { name: 'Sign in again' })).toBeVisible();
  await staffCtx.close();
});
