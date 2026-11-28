import { api, expect, json, SEED, signIn, test } from '../support';

/*
 * The invoice PDF is rendered on the server and handed out as a short-lived signed link
 * (B7, D-334): GET /api/orders/[id]/invoice answers 303 to it, and the link serves a real PDF.
 * The invoice screen's "Download PDF" opens the same link.
 */
test('invoice PDF: 303 to a signed link that serves a PDF; Download PDF opens it', async ({ page, context }) => {
  await signIn(context, 'admin');
  await page.goto(`/admin/bookings/${SEED.bookingId}/invoice`);
  await expect(page.locator('[data-print-ready]')).toBeAttached();

  const { booking } = await json<{ booking: { orderId: string; bookingNumber: string } }>(await api(page).get(`/api/bookings/${SEED.bookingId}`));
  const res = await api(page).get(`/api/orders/${booking.orderId}/invoice?format=a4&bookingId=${SEED.bookingId}`, { maxRedirects: 0, headers: { Accept: 'application/pdf' } });
  expect(res.status()).toBe(303);
  const location = res.headers()['location']!;
  expect(location).toBeTruthy();

  const pdf = await page.request.get(new URL(location, api(page).origin).toString());
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toContain('application/pdf');
  const body = await pdf.body();
  expect(body.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(body.length).toBeGreaterThan(2000);

  // A signed link that was tampered with is refused.
  const forged = new URL(location, api(page).origin);
  forged.searchParams.set('sig', 'x'.repeat(43));
  expect((await page.request.get(forged.toString())).ok()).toBe(false);

  // The button opens the same endpoint in a new tab (headless Chromium can't show a PDF, so the URL is
  // captured instead of following the tab) and that URL serves the PDF too.
  await page.evaluate(() => {
    const w = window as unknown as { __opened: string[]; open: (url?: string | URL) => null };
    w.__opened = [];
    w.open = (url) => (w.__opened.push(String(url)), null);
  });
  await page.getByRole('button', { name: /Download PDF/ }).click();
  const opened = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toContain(`/api/orders/${booking.orderId}/invoice`);
  const viaButton = await page.request.get(new URL(opened[0]!, api(page).origin).toString());
  expect(viaButton.headers()['content-type']).toContain('application/pdf');
});
