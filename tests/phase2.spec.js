import { test, expect } from '@playwright/test';
import { seedCheckout, fillDelivery, savedOrders, openAdmin } from './phase-historical-fixtures.js';

test.describe('Phase 2 Acceptance Tests', () => {

  test('1. Invalid and expired coupons are rejected with Arabic reasons', async ({ page }) => {
    await seedCheckout(page,{lang:'ar',coupons:[{code:'EXPIRED50',discountPercent:50,expiryDate:'2020-01-01',active:true}]});
    await page.goto('/#/cart');
    await page.reload();
    for (const [code, message] of [['INVALID_CODE_999','غير صالح'],['EXPIRED50','انتهت صلاحيته']]) {
      await page.locator('#coupon-input').fill(code);
      await page.locator('#coupon-input').press('Enter');
      await expect(page.locator('#buy-coupon-feedback')).toContainText(message);
    }
  });

  test('2. Checkout without phone or governorate shows inline errors and keeps the form', async ({ page }) => {
    await seedCheckout(page,{lang:'ar'});
    await page.goto('/#/checkout');
    await page.locator('#buy-name').fill('ضيف تجريبي');
    await page.locator('#checkout-submit-btn').click();
    await expect(page.locator('#buy-error-phone')).not.toBeEmpty();
    await expect(page.locator('#buy-error-destination')).not.toBeEmpty();
    await expect(page.locator('#buy-name')).toHaveValue('ضيف تجريبي');
    expect(await savedOrders(page)).toEqual([]);
  });

  test('3. Guest checkout creates a demo order and exposes it to the local admin', async ({ page }) => {
    await seedCheckout(page);
    await page.goto('/#/checkout');
    await fillDelivery(page, 'alexandria');
    await page.locator('#checkout-submit-btn').click();
    await expect(page.locator('#order-confirmation-modal h1')).toHaveText('Demo order received');
    const [order] = await savedOrders(page);
    expect(order.id).toMatch(/^S21-\d{6}-[23456789A-HJ-NP-Z]{6,8}$/);
    expect(order.demoCheckout).toBe(true);
    expect(order.customer.name).toBe('Demo Guest');
    await expect(page.locator('.buy-order-id')).toContainText(order.id);
    await openAdmin(page, 'orders');
    const orders = page.locator('#orders-list-container');
    await expect(orders).toContainText(order.id);
    await expect(orders).toContainText('Demo Guest');
  });

  test('4. Status transition pending -> shipped directly is rejected', async ({ page }) => {
    // Seed an order with status 'pending' (جديد)
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      const order = {
        id: 'S21-TRANS-TEST',
        date: new Date().toISOString(),
        status: 'pending',
        customer: {
          name: 'اختبار انتقال الحالة',
          phone: '01012345678',
          governorate: 'القاهرة',
          address: 'شارع التحرير',
          notes: ''
        },
        items: [{ id: 'stk-1', sku: 'DEV-01', nameAr: 'جيت بوش', size: '8 سم', quantity: 1, price: 35 }],
        subtotal: 35,
        shippingCost: 35,
        total: 70,
        payment: 'عند الاستلام',
        statusHistory: [{ status: 'pending', timestamp: new Date().toISOString(), note: 'بداية' }]
      };
      localStorage.setItem('stickify21_orders', JSON.stringify([order]));
    });

    // Login to Admin
    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });
    await page.fill('#admin-pin-input', '2121');
    await page.click('#admin-login-btn');
    await page.locator('#tab-btn-orders').click();

    // Find the status dropdown for this order
    const statusSelect = page.locator('#status-select-S21-TRANS-TEST');
    await expect(statusSelect).toBeVisible();
    await expect(statusSelect).toHaveValue('pending');

    await expect(statusSelect.locator('option[value=shipped]')).toBeDisabled();
    expect((await savedOrders(page))[0].status).toBe('pending');
  });

  test('5. 5 wrong admin pins locks out', async ({ page }) => {
    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#admin-lock-screen');

    // Clear rate limit for clean test state
    await page.evaluate(() => {
      sessionStorage.clear();
      localStorage.removeItem('stickify21_admin_rate_limit');
    });
    await page.reload({ waitUntil: 'domcontentloaded' });

    const pinInput = page.locator('#admin-pin-input');
    const loginBtn = page.locator('#admin-login-btn');

    // Submit 5 incorrect PINs
    for (let i = 1; i <= 5; i++) {
      await expect(loginBtn).toBeEnabled();
      await pinInput.fill(`000${i}`);
      await loginBtn.click();
      await expect(pinInput).toHaveValue('');
    }

    // After 5 attempts, lockout warning message must be visible and inputs disabled
    const warning = page.locator('#lockout-warning-message');
    await expect(warning).toBeVisible();
    await expect(warning).not.toBeEmpty();
    await expect(pinInput).toBeDisabled();
    await expect(loginBtn).toBeDisabled();
  });

});
