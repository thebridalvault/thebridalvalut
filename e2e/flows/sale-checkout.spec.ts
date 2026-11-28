import { api, expect, json, scan, SEED, signIn, test, watchConsole } from '../support';

/*
 * A sale at the register: scan a sale-only item, pay in full, F4. The server prices the line from
 * the product (never the screen), issues the invoice number and records the payment.
 */
test('sale checkout: scan, pay in full, invoice issued', async ({ page, context }) => {
  const console = watchConsole(page);
  await signIn(context, 'staff');
  await page.goto('/pos');
  await expect(page.locator('[data-scan-input]')).toBeFocused();

  await scan(page, SEED.barcodes.potliSale);
  await expect(page.getByText(/Added Zardozi Potli Bag/)).toBeVisible();
  await expect(page.locator('button[aria-keyshortcuts="F4"]')).toBeEnabled();

  const created = page.waitForResponse((r) => r.url().endsWith('/api/orders') && r.request().method() === 'POST');
  await page.keyboard.press('F4');
  const res = await created;
  expect(res.status()).toBe(201);
  expect(res.request().headers()['idempotency-key'], 'checkout sends an Idempotency-Key').toMatch(/^[0-9a-f-]{36}$/);

  await expect(page.getByText('Sale complete')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/TBV-\d{4}-\d+|TBV-\d+/).first()).toBeVisible();

  // The order on the server: paid in full at the product's price (₹2,200 = 220000 paise).
  const { sale } = (await res.json()) as { sale: { order: { id: string } } };
  const { order, payments } = await json<{ order: { status: string; totals: { total: number } }; payments: { kind: string; amount: number }[] }>(await api(page).get(`/api/orders/${sale.order.id}`));
  expect(order.totals.total).toBe(220000);
  expect(order.status).toBe('paid');
  expect(payments.filter((p) => p.kind === 'sale').reduce((s, p) => s + p.amount, 0)).toBe(220000);
  console.expectClean();
});
