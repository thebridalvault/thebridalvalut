import { randomUUID } from 'node:crypto';
import type { Request } from '@playwright/test';
import { api, expect, json, moveDay, scan, SEED, signIn, tabTo, test } from '../support';

/*
 * The hard rule: never double-book. Two tills want the one Blush Pink lehenga for the same days.
 * Till B has it in the cart with dates and a customer; till A books it first. B's checkout is
 * refused inside the transaction ("No longer available"), the cart is kept, nothing is charged,
 * and the server holds exactly one booking for those days.
 */
test('two tills, one dress, same days: the second checkout is refused', async ({ browser }) => {
  const tillB = await browser.newContext();
  await signIn(tillB, 'staff');
  const b = await tillB.newPage();
  const checks: Request[] = [];
  b.on('request', (r) => r.url().endsWith('/api/availability/check') && r.method() === 'POST' && checks.push(r));
  await b.goto('/pos');
  await expect(b.locator('[data-scan-input]')).toBeFocused();
  await scan(b, SEED.barcodes.blushRental);
  await expect(b.getByText(/Added Blush Pink Mirror-work Lehenga/)).toBeVisible();

  await b.keyboard.press('F4');
  const dialog = b.getByRole('dialog');
  await expect(dialog.locator('[data-day]').first()).toBeVisible();
  await tabTo(b, (el) => el.day !== null, { what: 'the day grid' });
  for (let i = 0; i < 120; i++) {
    const { label } = await moveDay(b, 'ArrowRight');
    if (i >= 34 && !/booked|cleaning|not available|unavailable/.test(label)) break;
  }
  await b.keyboard.press('Enter');
  await moveDay(b, 'ArrowRight');
  await b.keyboard.press('Enter');
  await tabTo(b, (el) => el.text.includes('Use these dates'), { what: 'Use these dates' });
  await b.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await b.keyboard.press('F3');
  await expect(b.locator('#pos-customer')).toBeFocused();
  await b.keyboard.type(SEED.customerPhone, { delay: 20 });
  await expect(b.getByRole('option').first()).toBeVisible();
  await b.keyboard.press('ArrowDown');
  await b.keyboard.press('Enter');
  await expect(b.locator('button[aria-keyshortcuts="F4"]')).toBeEnabled();

  // The dates B chose, from its own availability check.
  await expect.poll(() => checks.length).toBeGreaterThan(0);
  const lines = (checks.at(-1)!.postDataJSON() as { lines: { productId: string; startDate?: string; endDate?: string }[] }).lines;
  const line = lines.find((l) => l.productId === SEED.productIds.blush && l.startDate)!;
  expect(line, 'B checked the dress for its dates').toBeTruthy();

  // Till A books the same dress for the same days first.
  const tillA = await browser.newContext();
  await signIn(tillA, 'staff');
  const a = await tillA.newPage();
  await a.goto('/pos');
  const first = await a.request.post(`${api(a).origin}/api/orders`, {
    headers: { Origin: api(a).origin, 'Idempotency-Key': randomUUID() },
    data: { customerId: SEED.customerId, termsAccepted: true, payments: [], lines: [{ type: 'rental', productId: SEED.productIds.blush, qty: 1, startDate: line.startDate, endDate: line.endDate }] },
  });
  expect(first.status(), await first.text()).toBe(201);

  // B completes: refused by the server, the cart stays, no confirmation.
  const refused = b.waitForResponse((r) => r.url().endsWith('/api/orders') && r.request().method() === 'POST');
  await b.keyboard.press('F4');
  const res = await refused;
  expect(res.status()).toBe(409);
  expect((await res.json()).error.code).toBe('BOOKING_CONFLICT');
  await expect(b.locator('[role="alert"]:not(#__next-route-announcer__)').filter({ hasText: /No longer available/i }).first()).toBeVisible();
  await expect(b.getByText('Booking confirmed')).toHaveCount(0);
  await expect(b.locator('article').filter({ hasText: 'Blush Pink' })).toHaveCount(1);

  // Exactly one booking blocks those days.
  const { total } = await json<{ total: number }>(await api(a).get(`/api/bookings?productId=${SEED.productIds.blush}&from=${line.startDate}&to=${line.endDate}&status=reserved`));
  expect(total).toBe(1);
  await Promise.all([tillA.close(), tillB.close()]);
});
