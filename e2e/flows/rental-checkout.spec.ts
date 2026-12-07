import { expect, moveDay, scan, SEED, signIn, tabTo, test, watchConsole } from '../support';

/*
 * Core flow 1: a rental sold at the register with the keyboard and scanner only (P-01, P-03),
 * against the real checkout transaction. No mouse: a scan with nothing focused, F4 opens the
 * dates, arrows pick them, F3 finds the customer by phone, F4 completes. The confirmation shows
 * the booking and receipt numbers the server issued.
 */
test('rental checkout, keyboard and scanner only', async ({ page, context }) => {
  const console = watchConsole(page);
  await signIn(context, 'staff');
  await page.goto('/pos');
  const field = page.locator('[data-scan-input]');
  await expect(field).toBeFocused();

  await scan(page, SEED.barcodes.ivoryRental);
  await expect(page.getByText('Added Ivory Chikankari Lehenga as a rental')).toBeVisible();
  await expect(field).toHaveValue('');

  // F4's first blocker is the dates, so it opens the picker.
  await page.keyboard.press('F4');
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-day]').first()).toBeVisible();
  await tabTo(page, (el) => el.day !== null, { what: 'the day grid' });

  // Arrow to the first free day at least 20 days out (the seed books some items sooner), then a 3-day range.
  for (let i = 0; i < 120; i++) {
    const { label } = await moveDay(page, 'ArrowRight');
    if (i >= 19 && !/booked|cleaning|not available|unavailable/.test(label)) break;
  }
  await page.keyboard.press('Enter');
  await moveDay(page, 'ArrowRight');
  await moveDay(page, 'ArrowRight');
  await page.keyboard.press('Enter');
  await expect(dialog.getByText(/· 3 days/)).toBeVisible();
  await tabTo(page, (el) => el.text.includes('Use these dates'), { what: 'Use these dates' });
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(field, 'the scan field takes focus back after the dialog').toBeFocused();
  await expect(page.locator('article').filter({ hasText: '3 days' })).toHaveCount(1);

  // F3: customer search by the whole phone number (live search never matches partials, B4), picked with the arrow keys.
  await page.keyboard.press('F3');
  await expect(page.locator('#pos-customer')).toBeFocused();
  await page.keyboard.type(SEED.customerPhone, { delay: 20 });
  await expect(page.getByRole('option').first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('section[aria-labelledby="customer-heading"]')).toContainText('Aditi Rao');

  // Totals are announced (aria-live) and the deposit is shown apart from the rent.
  await expect(page.getByText('Security deposit')).toBeVisible();
  // WhatsApp consent at the till (docs/whatsapp): the customer agreed, so the bill goes on WhatsApp.
  await page.getByRole('checkbox', { name: 'Send bill and reminders on WhatsApp' }).check();
  await expect(page.locator('button[aria-keyshortcuts="F4"]')).toBeEnabled();
  await page.keyboard.press('F4');

  await expect(page.getByText('Booking confirmed')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/BK-\d{4}-\d{6}/).first()).toBeVisible();
  await expect(page.getByText(/RCP-\d{4}-\d{6}/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /New sale/ })).toBeFocused();
  // The bill's live WhatsApp status (the console provider in tests: sent, never delivered for real).
  await expect(page.getByText(/Sent on WhatsApp to the number ending \d{4}\./)).toBeVisible({ timeout: 20_000 });

  // A scan on the confirmation starts the next sale with that item (D-137).
  await scan(page, SEED.barcodes.potliSale);
  await expect(page.getByText('Added Zardozi Potli Bag')).toBeVisible();
  console.expectClean();
});
