import { test, expect } from '@playwright/test';
import { openAdmin } from './phase-historical-fixtures.js';

test.describe('Phase 1 Acceptance Tests', () => {

  test('1. Zero console errors on clean load of index.html, admin.html, and packing-slip.html', async ({ page }) => {
    const errors = [];
    page.on('console', msg => {
      if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(msg.location().url)) return;
      if (msg.type() === 'error') {
        errors.push(msg.text());
      }
    });
    page.on('pageerror', err => {
      errors.push(err.message);
    });

    await page.goto('/');
    await expect(page.locator('#featured-grid article')).toHaveCount(4);
    expect(errors, 'index.html has console errors').toEqual([]);

    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });
    expect(errors, 'admin.html has console errors').toEqual([]);

    await page.goto('/packing-slip.html', { waitUntil: 'domcontentloaded' });
    expect(errors, 'packing-slip.html has console errors').toEqual([]);
  });

  test('2. Sticker size selection and the visual size guide reflect the current sizes and prices', async ({ page }) => {
    await page.goto('/#/product/stk-1');
    const detail = page.locator('#product-detail-modal');
    const price = detail.locator('#product-detail-total-price');
    await detail.locator('[data-detail-finish=matte]').click();
    for (const [size, amount] of [['small', 25], ['medium', 35], ['large', 50]]) {
      await detail.locator('[data-detail-size=' + size + ']').click();
      await expect(price).toHaveText('EGP ' + amount);
    }
    await detail.locator('a[href="#/size-guide"]').click();
    const plates = page.locator('.guide-size-plate');
    await expect(plates).toHaveCount(3);
    const sizes = await plates.evaluateAll(plates => {
      return plates.map(plate => plate.getBoundingClientRect().width);
    });
    expect(sizes).toHaveLength(3);
    expect(sizes[0]).toBeLessThan(sizes[1]);
    expect(sizes[1]).toBeLessThan(sizes[2]);
  });

  test('3. Bookmarks are excluded from the sticker bundle builder', async ({ page }) => {
    await page.goto('/#/catalog?category=bookmarks');
    await page.locator('#products-grid article h3 a').first().click();
    await expect(page.locator('#product-detail-modal')).toBeVisible();
    await expect(page.locator('#product-detail-modal [onclick*="addDetailProductToPack"]')).toHaveCount(0);
    await page.goto('/#/bundle');
    const categories = page.locator('#studio-bundle-category');
    await expect(categories.locator('option[value=bookmarks]')).toHaveCount(0);
    await page.locator('#studio-bundle-search').fill('bookmark');
    await expect(page.locator('[data-bundle-product]')).toHaveCount(0);
  });

  test('4. A five-sticker bundle applies its discount and is removed as one cart line', async ({ page }) => {
    await page.goto('/#/bundle');
    const card = page.locator('[data-bundle-product=stk-anm-15]');
    await card.locator('[name=size]').selectOption('small');
    await card.locator('[name=finish]').selectOption('matte');
    for (let i = 0; i < 5; i++) await card.getByRole('button',{name:'Add sticker'}).click();
    await page.locator('[data-bundle-commit]').click();
    const lines = page.locator('#cart-modal [data-buy-index]');
    await expect(lines).toHaveCount(1);
    await expect(lines.first().locator('.buy-line-price')).toHaveText('EGP 100');
    await lines.first().locator('[data-buy-remove]').click();
    await expect(lines).toHaveCount(0);
    await expect(page.locator('#cart-modal')).toContainText('Your cart is empty');
  });

  test('5. XSS Prevention: malicious customer name renders as plain text without executing', async ({ page }) => {
    const maliciousPayload = '<img src=x onerror="window.__xssTriggered=true">';
    
    // Set an order with XSS payload in localStorage
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate((payload) => {
      const order = {
        id: 'S21-XSS-TEST',
        date: '2026/11/16',
        status: 'جديد',
        customer: {
          name: payload,
          phone: '01043546503',
          city: 'القاهرة',
          address: '123 Test St',
          notes: 'XSS test'
        },
        payment: 'عند الاستلام',
        total: 100,
        items: [
          { sku: 'DEV-01', nameAr: 'جيت بوش ' + payload, size: '8 سم', qty: 1, price: 35 }
        ]
      };
      localStorage.setItem('stickify21_orders', JSON.stringify([order]));
    }, maliciousPayload);

    // 1. Check Admin Portal
    await openAdmin(page, 'orders');
    await expect(page.locator('#orders-list-container')).toContainText(maliciousPayload);

    const adminHtml = await page.innerHTML('#orders-list-container');
    // Must be escaped HTML entity, not live element
    expect(adminHtml).toContain('&lt;img src=x onerror=');
    const xssInAdmin = await page.evaluate(() => window.__xssTriggered);
    expect(xssInAdmin).toBeUndefined();

    // 2. Check Packing Slip
    await page.goto('/packing-slip.html?id=S21-XSS-TEST', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#customer-name');
    const customerNameText = await page.innerText('#customer-name');
    expect(customerNameText).toBe(maliciousPayload);

    const itemsGridHtml = await page.innerHTML('#items-grid');
    expect(itemsGridHtml).toContain('&lt;img src=x');
    const xssInSlip = await page.evaluate(() => window.__xssTriggered);
    expect(xssInSlip).toBeUndefined();
  });

  test('6. Playground drag moves the placed sticker', async ({ page }) => {
    await page.goto('/#/preview');
    await page.locator('[data-preview-product=stk-anm-15]').click();
    const sticker = page.locator('#studio-placed-sticker');
    await sticker.scrollIntoViewIfNeeded();
    const box = await sticker.boundingBox();
    expect(box).not.toBeNull();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 50, {steps: 5});
    await page.mouse.up();
    await expect.poll(async () => (await sticker.boundingBox()).x).toBeGreaterThan(box.x);
  });

});
