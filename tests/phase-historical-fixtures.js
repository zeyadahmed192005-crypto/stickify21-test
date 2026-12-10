import { expect } from '@playwright/test';

export const standardLine = {
  id: 'qa-line', productId: 'stk-anm-15', sku: 'ANM-15', type: 'sticker', category: 'anime',
  name: 'QA product', nameEn: 'QA product', price: 25, sizeKey: 'small', finish: 'matte', quantity: 1
};

export async function seedCheckout(page, {lang = 'en', settings = {}, coupons, items = [standardLine]} = {}) {
  await page.goto('/?lang=' + lang);
  await expect(page.locator('#featured-grid article')).toHaveCount(4);
  await page.evaluate(({settings, coupons, items}) => {
    localStorage.setItem('stickify21_cart', JSON.stringify(items));
    const key = 'stickify21_settings';
    localStorage.setItem(key, JSON.stringify({...JSON.parse(localStorage.getItem(key) || '{}'), ...settings}));
    if (coupons) localStorage.setItem('stickify21_coupons', JSON.stringify(coupons));
  }, {settings, coupons, items});
}

export async function fillDelivery(page, destination = 'cairo') {
  await page.locator('#buy-name').fill('Demo Guest');
  await page.locator('#buy-phone').fill('01000000001');
  await page.locator('#buy-destination').selectOption(destination);
  await page.locator('#buy-city').fill('Demo City');
  await page.locator('#buy-address').fill('42 Private Demo Lane');
}

export const savedOrders = page => page.evaluate(() => JSON.parse(localStorage.getItem('stickify21_orders') || '[]'));

export async function openAdmin(page, tab) {
  await page.goto('/admin.html');
  await page.locator('#admin-pin-input').fill('2121');
  await page.locator('#admin-login-btn').click();
  await expect(page.locator('#admin-dashboard-app')).toBeVisible();
  if (tab) await page.locator('#tab-btn-' + tab).click();
}
