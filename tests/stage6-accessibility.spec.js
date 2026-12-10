import { expect, test } from '@playwright/test';

test('product details keep keyboard focus inside and return it to the catalog', async ({ page }) => {
  await page.goto('/#/catalog');
  const tag = page.locator('#tag-filter-chips button').nth(1);
  await tag.press('Enter');
  await expect(tag).toBeFocused();
  await expect(tag).toHaveAttribute('aria-pressed', 'true');
  await tag.press('Enter');
  await expect(tag).toHaveAttribute('aria-pressed', 'false');

  const opener = page.locator('#products-grid .card-art-link').first();
  await opener.press('Enter');
  const dialog = page.getByRole('dialog');
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  await expect(close).toBeFocused();
  await page.locator('#search-input').focus();
  await expect(close).toBeFocused();

  await page.keyboard.press('Shift+Tab');
  await expect(dialog.locator(':focus')).toBeVisible();
  await expect(close).not.toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('the admin product editor has a name and returns keyboard focus to its opener', async ({ page }) => {
  await page.goto('/admin.html');
  await expect(page.getByRole('main')).toContainText('Admin sign-in');
  await page.getByLabel('Admin PIN').fill('2121');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('#tab-btn-products').click();
  await expect(page.getByRole('checkbox', { name: 'Select all products' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Select .+ \(.+\)/ }).first()).toBeVisible();
  await expect(page.getByLabel('Filter products by category')).toBeVisible();

  const opener = page.locator('button[onclick="openProductModal()"]');
  await opener.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Add a product' });
  const close = dialog.getByRole('button', { name: 'Close product editor' });
  await expect(close).toBeFocused();
  await page.locator('#tab-btn-settings').focus();
  await expect(close).toBeFocused();

  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Save product' })).toBeFocused();
  const upload = dialog.getByLabel('Upload PNG');
  await upload.focus();
  const chooser = page.waitForEvent('filechooser');
  await upload.press('Enter');
  expect(await chooser).toBeTruthy();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('custom print navigation respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const scrollIntoView = Element.prototype.scrollIntoView;
    window.smoothScrolls = 0;
    Element.prototype.scrollIntoView = function (options) {
      if (options?.behavior === 'smooth') window.smoothScrolls++;
      return scrollIntoView.call(this, options);
    };
  });
  await page.goto('/#/custom-print');
  await expect(page.locator('#custom-order h1')).toBeVisible();
  expect(await page.evaluate(() => window.smoothScrolls)).toBe(0);
});
