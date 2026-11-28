import { api, expect, json, SEED, signIn, tabTo, test, watchConsole } from '../support';

/*
 * Core flow 2: a late rental comes back (P-07 → P-09), keyboard only. Aditi Rao's booking ended
 * three days before the seed ran, so the server charges the late fee from the store's rule,
 * takes it from the deposit, and the rest of the deposit is refunded. The booking goes to
 * cleaning and the ledger holds the fee and the refund.
 */
test('late return: late fee from the deposit, the rest refunded, keyboard only', async ({ page, context }) => {
  const console = watchConsole(page);
  await signIn(context, 'staff');
  await page.goto(`/pos/bookings/${SEED.lateBookingId}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('BK-');
  await expect(page.getByText('Picked up').first()).toBeVisible();

  await tabTo(page, (el) => el.tag === 'BUTTON' && el.text.startsWith('Mark returned'), { what: 'Mark returned', max: 80 });
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Fees and deposit')).toBeVisible();
  await expect(dialog.getByRole('radio', { name: 'Good' }).first()).toBeChecked();
  await expect(dialog.getByText(/Late fee/i).first()).toBeVisible();
  await expect(dialog.getByText(/Suggested refund/)).toBeVisible();
  const confirm = dialog.getByRole('button', { name: /^Confirm return · refund ₹/ });
  await expect(confirm).toBeEnabled();

  await tabTo(page, (el) => el.tag === 'BUTTON' && el.text.startsWith('Confirm return'), { what: 'Confirm return', max: 80 });
  await page.keyboard.press('Enter');
  // The seed parks a later booking on the Ruby lehenga during its cleaning days, on purpose: the
  // saved return says so, and Done closes it.
  const saved = page.getByRole('dialog', { name: 'Return saved' });
  await expect(saved.getByText('This return collides with a later booking')).toBeVisible({ timeout: 20_000 });
  await saved.getByRole('button', { name: 'Done' }).press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('In cleaning').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Mark cleaned/ })).toBeVisible();

  const { booking, payments } = await json<{ booking: { status: string; depositHeld?: number }; payments: { kind: string; direction: string; amount: number; method: string }[] }>(
    await api(page).get(`/api/bookings/${SEED.lateBookingId}`)
  );
  expect(booking.status).toBe('returned');
  const lateFee = payments.filter((p) => p.kind === 'late_fee').reduce((s, p) => s + p.amount, 0);
  const refunded = payments.filter((p) => p.kind === 'deposit_refund' && p.method !== 'Deposit offset').reduce((s, p) => s + p.amount, 0);
  expect(lateFee, 'a late fee was charged').toBeGreaterThan(0);
  expect(lateFee % 100000, 'the fee is whole days at ₹1,000 a day per item').toBe(0);
  expect(refunded, 'the rest of the deposit was refunded').toBeGreaterThan(0);
  console.expectClean();
});
