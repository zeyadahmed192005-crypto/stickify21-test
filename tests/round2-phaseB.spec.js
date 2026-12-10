import { test, expect } from '@playwright/test';
import { seedCheckout, standardLine, fillDelivery, savedOrders, openAdmin } from './phase-historical-fixtures.js';

test.describe('Round 2 - Phase B: Pricing, Payments & Holographic Purge', () => {

  test('R3: Holographic finish completely removed from filters, product cards, detail modal, admin and migrated to glossy', async ({ page }) => {
    // 1. Check storefront finish filter
    await page.goto('/#/catalog');
    const filters = await page.locator('#catalog-sticker-filters [name=finish] option').evaluateAll(options=>options.map(option=>option.value));
    expect(filters).toEqual(['all','glossy','matte']);

    // 2. Open product detail modal
    await page.goto('/#/product/stk-logo', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#product-detail-modal:not(.hidden)');

    // Finishes in detail modal: only matte and glossy allowed
    const finishOptions = page.locator('#modal-finish-options button, input[name="product-finish"]');
    const finishCount = await finishOptions.count();
    expect(finishCount).toBeGreaterThanOrEqual(1);
    const finishModalTexts = await page.locator('#modal-finish-options').innerText();
    expect(finishModalTexts).not.toContain('هولوجرافيك');
    expect(finishModalTexts).not.toContain('holographic');

    // 3. Migration: Pre-populate an item with holographic finish in localStorage and verify migration to glossy
    await page.evaluate(() => {
      const prods = JSON.parse(localStorage.getItem('stickify21_products') || '[]');
      if (prods.length > 0) {
        prods[0].finish = 'holographic';
        prods[0].finishes = ['matte', 'holographic'];
        prods[1].finish = 'matte';
        prods[1].finishes = ['matte'];
        localStorage.setItem('stickify21_products', JSON.stringify(prods));
        localStorage.setItem('stickify21_schema_version','"2.0.0"');
      }
    });

    await page.reload();
    await expect(page.locator('#product-detail-modal')).toBeVisible();

    const migratedProds = await page.evaluate(() => JSON.parse(localStorage.getItem('stickify21_products') || '[]'));
    expect(migratedProds[0].finish).not.toBe('holographic');
    expect(migratedProds[0].finish).toBe('glossy');
    expect(migratedProds[0].finishes).toEqual(['matte','glossy']);
    expect(migratedProds[1].finishes).toEqual(['matte']);
    await openAdmin(page,'products');
    await page.locator('button[onclick="openProductModal()"]').click();
    expect(await page.locator('#prod-finish option').evaluateAll(options=>options.map(option=>option.value))).toEqual(['glossy','matte']);
  });

  test('R10: Five loose stickers are not converted into a discounted bundle automatically', async ({ page }) => {
    await seedCheckout(page,{items:[{...standardLine,quantity:5}]});
    await page.goto('/#/cart');
    await expect(page.locator('#cart-modal [data-buy-index]')).toHaveCount(1);
    await expect(page.locator('#cart-modal .buy-quantity output')).toHaveText('5');
    await expect(page.locator('#cart-modal .buy-line-price')).toHaveText('EGP 125');
    await expect(page.locator('#cart-modal [data-edit-studio-bundle]')).toHaveCount(0);
    const saved = await page.evaluate(()=>JSON.parse(localStorage.getItem('stickify21_cart')));
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({type:'sticker',quantity:5});
  });

  test('R12: Admin enables a transfer account, checkout requires proof, and Admin verifies the saved receipt', async ({ page }) => {
    await seedCheckout(page);
    await openAdmin(page,'settings');
    await page.locator('#pay-acc-instapay-handle').fill('qa-transfers@sample');
    await page.locator('#pay-acc-instapay-active').check();
    await page.locator('button[onclick*=savePaymentAccountsSettings]').click();
    await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('stickify21_settings')).electronicPaymentsConfigured)).toBe(true);
    await page.goto('/#/checkout');
    await fillDelivery(page);
    await page.locator('#pay-instapay').check();
    await expect(page.locator('#buy-transfer')).toContainText('qa-transfers@sample');
    await page.locator('#checkout-submit-btn').click();
    await expect(page.locator('#buy-error-receipt')).toContainText('Attach a valid transfer receipt');
    await page.locator('#checkout-receipt').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=','base64')});
    await expect(page.locator('#buy-receipt-preview img')).toBeVisible();
    await page.locator('#checkout-submit-btn').click();
    await expect(page.locator('#order-confirmation-modal')).toContainText('Under manual review');
    await page.goto('/admin.html');
    await page.locator('#tab-btn-orders').click();
    await page.locator('button[onclick^="openOrderDetailModal"]').first().click();
    await expect(page.locator('#modal-payment-proof-thumb')).toBeVisible();
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#verify-payment-btn').click();
    await expect.poll(async () => (await savedOrders(page))[0].paymentVerified).toBe(true);
  });

  test('A6 & A7: Admin quick order filters (Today, Needs Preparing, Needs Shipping, Unverified Payment) and WhatsApp templates', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#featured-grid article')).toHaveCount(4);

    await page.evaluate(() => {
      const todayIso = new Date().toISOString();
      const testOrders = [
        {
          id: 'S21-P2-ORD1',
          date: todayIso,
          status: 'confirmed',
          customer: { name: 'علي حسن', phone: '01011111111', city: 'القاهرة' },
          paymentMethod: 'instapay',
          paymentVerified: false,
          total: 100,
          lines: [{ type: 'single', sku: 'S21-01', name: 'شعار', unitPrice: 35, quantity: 1 }]
        },
        {
          id: 'S21-P2-ORD2',
          date: todayIso,
          status: 'ready',
          customer: { name: 'نهى طارق', phone: '01022222222', city: 'الجيزة' },
          paymentMethod: 'cod',
          paymentVerified: true,
          total: 150,
          lines: [{ type: 'single', sku: 'S21-02', name: 'جيت بوش', unitPrice: 35, quantity: 1 }]
        }
      ];
      localStorage.setItem('stickify21_orders', JSON.stringify(testOrders));
    });

    await openAdmin(page,'orders');
    // Check Quick Filter Tabs exist on orders page (A6)
    const filterTabs = page.locator('#orders-quick-filter-tabs, .order-quick-filter');
    await expect(filterTabs).toBeVisible();
    for (const filter of ['today','needs_preparing','needs_shipping','unverified_payment']) {
      await expect(filterTabs.locator('[data-quick-filter='+filter+']')).toBeVisible();
    }

    // Check quick filter buttons
    const filterReadyBtn = page.locator('button[data-quick-filter="needs_shipping"], button:has-text("محتاج شحن")');
    await expect(filterReadyBtn).toBeVisible();
    await filterReadyBtn.click();

    // Only S21-P2-ORD2 (status ready) should be displayed
    const rows = page.locator('#orders-list-container > div');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('S21-P2-ORD2');

    // Check Settings has WhatsApp Message Templates manager (A7)
    await page.click('#tab-btn-settings');
    await page.waitForSelector('#tab-settings:not(.hidden)');

    const waTemplatesManager = page.locator('#whatsapp-templates-manager');
    await expect(waTemplatesManager).toBeVisible();
    await expect(waTemplatesManager.locator('#wa-template-ready')).toBeVisible();
    await expect(waTemplatesManager.locator('#wa-template-shipped')).toBeVisible();
  });

});
