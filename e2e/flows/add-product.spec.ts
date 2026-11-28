import { expect, focused, SEED, signIn, tabTo, test, watchConsole } from '../support';

/*
 * Core flow 3: an admin adds a rental product (AD-03), keyboard only: Tab through the form,
 * choose the category with the arrow keys, Enter on "Add product". The product is saved on the
 * server, opens, and is findable in the inventory list.
 */
const NAME = 'Emerald Silk Anarkali (e2e)';
const SKU = 'ANK-EMR-E2E';
const DUP_SKU = 'ANK-DUP-E2E';

async function fillForm(page: import('@playwright/test').Page, sku = SKU) {
  await tabTo(page, (el) => el.label.startsWith('Name'), { what: 'Name' });
  await page.keyboard.type(NAME);
  await tabTo(page, (el) => el.label.startsWith('SKU'), { what: 'SKU' });
  await page.keyboard.type(sku);
  await tabTo(page, (el) => el.tag === 'SELECT' && el.label.startsWith('Category'), { what: 'Category' });
  // Type-ahead picks an option on a closed native select (arrow keys open it on macOS).
  await page.keyboard.type('Leh');
  await tabTo(page, (el) => el.label.startsWith('Rental price'), { what: 'Rental price' });
  await page.keyboard.type('15000');
}

test('add a rental product, keyboard only', async ({ page, context }) => {
  const console = watchConsole(page);
  await signIn(context, 'admin');
  await page.goto('/admin/inventory/new');
  await expect(page.getByRole('heading', { level: 1, name: 'New product' })).toBeVisible();
  await expect(page.locator('select[name="category"] option').nth(1)).toBeAttached();
  await fillForm(page);
  const category = await page.locator('select[name="category"]').inputValue();
  expect(category, 'a category was chosen by keyboard').not.toBe('');
  // The barcode follows the SKU until it's edited.
  await expect(page.getByRole('textbox', { name: /^Barcode/ })).toHaveValue(SKU);

  await tabTo(page, (el) => el.tag === 'BUTTON' && el.text === 'Add product', { what: 'Add product', max: 120 });
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/admin\/inventory\/[a-f0-9]{24}$/, { timeout: 45_000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(NAME);
  await expect(page.getByText('Product added').first()).toBeVisible();

  // Findable in the list: the inventory search takes name, SKU or barcode.
  await tabTo(page, (el) => el.tag === 'A' && el.text === 'Inventory' && el.label === '', { what: 'the Inventory link', max: 40, shift: true });
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/admin\/inventory$/);
  await tabTo(page, (el) => el.tag === 'INPUT' && el.label === 'Search', { what: 'the inventory search' });
  await page.keyboard.type(SKU);
  await expect(page.locator('tbody tr').filter({ hasText: NAME })).toHaveCount(1, { timeout: 10_000 });
  console.expectClean();
});

test('missing fields stop the save and focus the first one', async ({ page, context }) => {
  await signIn(context, 'admin');
  await page.goto('/admin/inventory/new');
  await expect(page.locator('select[name="category"] option').nth(1)).toBeAttached();
  await tabTo(page, (el) => el.tag === 'BUTTON' && el.text === 'Add product', { what: 'Add product', max: 120 });
  await page.keyboard.press('Enter');
  expect((await focused(page)).label).toMatch(/^Name/);
  await expect(page.getByText(/highlighted fields/)).toBeVisible();
});

test('a duplicate barcode lands on the barcode field (real 409 from the server)', async ({ page, context }) => {
  await signIn(context, 'admin');
  await page.goto('/admin/inventory/new');
  await expect(page.locator('select[name="category"] option').nth(1)).toBeAttached();
  await fillForm(page, DUP_SKU);
  // An existing tag: the Ruby lehenga's, already in stock.
  await page.getByRole('radio', { name: /An existing tag/ }).check();
  const barcode = page.getByRole('textbox', { name: /^Barcode/ });
  await barcode.fill(SEED.barcodes.rubyLehenga);
  await tabTo(page, (el) => el.tag === 'BUTTON' && el.text === 'Add product', { what: 'Add product', max: 120 });
  await page.keyboard.press('Enter');
  await expect(page.getByText(/is already on/).first()).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/admin\/inventory\/new/);
});
