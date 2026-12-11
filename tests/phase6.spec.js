import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
const qaArt = fileURLToPath(new URL('../assets/_originals/catalog/ANM-15.png',import.meta.url));
import { seedCheckout, fillDelivery, savedOrders, openAdmin } from './phase-historical-fixtures.js';

test.describe('Phase 6: Full End-to-End Integration & Migration-Ready Regression Suite', () => {

  test('1. Scenario 16: IndexedDB image upload compresses client-side to WebP <= 1000px and persists in IndexedDB', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const compressionResult = await page.evaluate(async () => {
      // 1. Create a large test image (1600 x 1200) using canvas
      const canvas = document.createElement('canvas');
      canvas.width = 1600;
      canvas.height = 1200;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FF5000';
      ctx.fillRect(0, 0, 1600, 1200);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '48px sans-serif';
      ctx.fillText('STICKIFY 21 LARGE TEST ARTWORK', 100, 200);

      const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
      const testFile = new File([blob], 'large-sticker-art.png', { type: 'image/png' });

      // 2. Import compression and IndexedDB functions
      const { compressImageToWebP, saveAssetToIndexedDb, getAssetFromIndexedDb } = await import('/src/data/localAdapter.js');

      // 3. Compress to WebP (max 1000px)
      const compressedBlob = await compressImageToWebP(testFile, 1000, 0.85);

      // Verify blob type
      const isWebP = compressedBlob.type === 'image/webp';

      // 4. Verify resulting dimensions
      const img = new Image();
      const imgUrl = URL.createObjectURL(compressedBlob);
      const dimensions = await new Promise((resolve) => {
        img.onload = () => {
          resolve({ width: img.width, height: img.height });
          URL.revokeObjectURL(imgUrl);
        };
        img.src = imgUrl;
      });

      // 5. Save to IndexedDB
      const assetId = 'asset-test-' + Date.now();
      await saveAssetToIndexedDb(assetId, compressedBlob, { originalName: testFile.name, type: compressedBlob.type });

      // 6. Retrieve from IndexedDB (returns Blob directly)
      const retrievedBlob = await getAssetFromIndexedDb(assetId);

      return {
        originalWidth: 1600,
        originalHeight: 1200,
        isWebP,
        compressedWidth: dimensions.width,
        compressedHeight: dimensions.height,
        retrievedMatches: retrievedBlob && retrievedBlob.size === compressedBlob.size,
        retrievedType: retrievedBlob ? retrievedBlob.type : null
      };
    });

    // Validations
    expect(compressionResult.isWebP).toBe(true);
    expect(compressionResult.compressedWidth).toBe(1000); // 1600 scaled down to 1000
    expect(compressionResult.compressedHeight).toBe(750); // 1200 * (1000/1600) = 750
    expect(compressionResult.retrievedMatches).toBe(true);
    expect(compressionResult.retrievedType).toBe('image/webp');
  });

  test('2. Mixed sticker and custom print checkout uses coupon scope, owner pricing and a reviewed local transfer', async ({ page }) => {
    await seedCheckout(page,{items:[],coupons:[{code:'QA10',active:true,discountPercent:10,validCategories:['tech']}],settings:{
      customPricing:{minWidth:1,maxWidth:20,minHeight:1,maxHeight:20,paymentMethods:['vodafone_cash'],rules:[
        {material:'Vinyl',cut:'die-cut',finish:'matte',tiers:[{min:10,unit:600,area:5}]}
      ]},
      electronicPaymentsConfigured:true,paymentAccounts:[{type:'vodafone_cash',active:true,number:'01000000002'}]
    }});
    await page.goto('/#/product/stk-1');
    const detail = page.locator('#product-detail-modal');
    await detail.locator('[data-detail-size=large]').click();
    await detail.locator('[data-detail-finish=matte]').click();
    await detail.getByRole('button',{name:'Add to Cart'}).click();
    await expect(page.locator('#cart-modal .buy-line-price')).toHaveText('EGP 50');
    await page.goto('/#/custom-print');
    await page.locator('#studio-artwork').setInputFiles(qaArt);
    await expect(page.locator('#studio-artwork-preview img')).toBeVisible();
    const print = page.locator('#print-studio-form');
    await print.locator('[name=locked]').uncheck();
    await print.locator('[name=width]').fill('8');
    await print.locator('[name=height]').fill('4');
    await print.locator('[name=material]').selectOption('Vinyl');
    await print.locator('[name=cut]').selectOption('die-cut');
    await print.locator('[name=finish]').selectOption('matte');
    await print.locator('[name=quantity]').fill('10');
    await expect(print.locator('#studio-print-quote')).toContainText('EGP 76');
    await print.locator('#studio-print-add').click();
    await expect(page.locator('#cart-modal [data-buy-index]')).toHaveCount(2);
    await page.locator('#coupon-input').fill('QA10');
    await page.locator('#coupon-input').press('Enter');
    await expect(page.locator('#buy-coupon-feedback')).toContainText('applied');
    await page.goto('/#/checkout');
    await fillDelivery(page,'alexandria');
    await expect(page.locator('#pay-vodafone')).toBeChecked();
    await expect(page.locator('#pay-cod')).toBeDisabled();
    await expect(page.locator('#buy-transfer')).toContainText('01000000002');
    await page.locator('#checkout-receipt').setInputFiles(qaArt);
    await expect(page.locator('#buy-receipt-preview img')).toBeVisible();
    await page.locator('#checkout-submit-btn').click();
    await expect(page.locator('#order-confirmation-modal')).toContainText('Under manual review');
    const [order] = await savedOrders(page);
    expect(order).toMatchObject({paymentMethod:'vodafone_cash',paymentVerified:false,subtotal:126,discount:5,shippingCost:45,total:166});
  });

  test('3. Complete Admin Workflow: Passcode -> State Lifecycle Transition -> Packing Slip', async ({ page }) => {
    // 3.1 Create sample order directly in storage
    const testOrderId = 'S21-FULL-CYCLE-01';
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate((id) => {
      const sampleOrder = {
        id,
        date: new Date().toISOString(),
        status: 'awaiting_confirmation',
        customer: {
          name: 'مريم الألفي',
          phone: '01043546503',
          governorate: 'الجيزة',
          address: 'الدقي، شارع مصدق',
          notes: 'عاجل'
        },
        items: [
          { id: 'stk-1', sku: 'DEV-01', nameAr: 'جيت بوش', size: '10 سم', quantity: 2, price: 50 },
          { id: 'bmk-1', sku: 'BMK-01', nameAr: 'فاصل دوستويفسكي', size: '15×5 سم', quantity: 1, price: 25 }
        ],
        subtotal: 125,
        discount: 10,
        shippingCost: 35,
        total: 150,
        payment: 'فودافون كاش',
        statusHistory: [
          { status: 'pending', timestamp: new Date().toISOString(), note: 'تم الإنشاء' },
          { status: 'awaiting_confirmation', timestamp: new Date().toISOString(), note: 'بانتظار التأكيد' }
        ]
      };
      const orders = JSON.parse(localStorage.getItem('stickify21_orders') || '[]');
      orders.unshift(sampleOrder);
      localStorage.setItem('stickify21_orders', JSON.stringify(orders));
    }, testOrderId);

    await openAdmin(page, 'orders');
    await page.locator('button[onclick^="openOrderDetailModal"]').first().click();
    const verify = page.locator('#verify-payment-btn');
    page.once('dialog',dialog=>dialog.accept());
    await verify.click();
    await expect.poll(async () => (await savedOrders(page))[0].paymentVerified).toBe(true);
    await page.locator('button[onclick="closeOrderDetailModal()"]').click();

    const statusSelect = page.locator(`#status-select-${testOrderId}`);
    await expect(statusSelect).toBeVisible();
    await expect(statusSelect).toHaveValue('awaiting_confirmation');

    // 3.3 Valid lifecycle transition: awaiting_confirmation -> confirmed
    page.once('dialog',dialog=>dialog.accept());
    await statusSelect.selectOption('confirmed');
    await page.waitForTimeout(300);
    await expect(statusSelect).toHaveValue('confirmed');

    // 3.4 Valid lifecycle transition: confirmed -> preparing
    await statusSelect.selectOption('preparing');
    await page.waitForTimeout(300);
    await expect(statusSelect).toHaveValue('preparing');

    // 3.5 Valid lifecycle transition: preparing -> ready -> shipped
    await statusSelect.selectOption('ready');
    await page.waitForTimeout(300);
    await expect(statusSelect).toHaveValue('ready');

    await statusSelect.selectOption('shipped');
    await page.locator('#ship-courier-select').selectOption('other');
    await page.locator('#ship-courier-custom').fill('Demo courier');
    await page.locator('#confirm-ship-btn').click();
    await expect(statusSelect).toHaveValue('shipped');

    // 3.6 Verify packing slip generation
    await page.goto(`/packing-slip.html?id=${testOrderId}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#packing-slip-card')).toBeVisible();
    await expect(page.locator('#order-id')).toContainText(testOrderId);
    await expect(page.locator('#customer-name')).toContainText('مريم الألفي');
    await expect(page.locator('#customer-address')).toContainText('الجيزة');
    await expect(page.locator('#payment-and-total')).toContainText('150');
  });

  test('4. Self-service tracking shows recorded lifecycle after matching the phone', async ({ page }) => {
    const trackedOrderId = 'S21-TRACK-DEMO';
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Seed order in localStorage
    await page.evaluate((id) => {
      const order = {
        id,
        date: new Date().toISOString(),
        status: 'shipped',
        customer: {
          name: 'كريم عبد العزيز',
          phone: '01043546503',
          governorate: 'القاهرة',
          address: 'المعادي',
          notes: ''
        },
        items: [{ id: 'stk-1', sku: 'DEV-01', nameAr: 'جيت بوش', size: '8 سم', quantity: 1, price: 35 }],
        subtotal: 35,
        shippingCost: 35,
        total: 70,
        payment: 'عند الاستلام',
        statusHistory: [
          { status: 'pending', timestamp: new Date().toISOString(), note: 'تم الإنشاء' },
          { status: 'awaiting_confirmation', timestamp: new Date().toISOString(), note: 'تأكيد' },
          { status: 'confirmed', timestamp: new Date().toISOString(), note: 'مؤكد' },
          { status: 'preparing', timestamp: new Date().toISOString(), note: 'تجهيز' },
          { status: 'shipped', timestamp: new Date().toISOString(), note: 'تم الشحن' }
        ]
      };
      localStorage.setItem('stickify21_orders', JSON.stringify([order]));
    }, trackedOrderId);

    await page.goto(`/#/track/${trackedOrderId}`);
    await expect(page.locator('#buy-tracking-id')).toHaveValue(trackedOrderId);
    const results = page.locator('#buy-track-result');
    await expect(results).toBeEmpty();
    await page.locator('#buy-tracking-phone').fill('01043546503');
    await page.locator('#buy-track-form [type=submit]').click();
    await expect(results).toContainText(trackedOrderId);
    await expect(results.locator('.buy-timeline')).toContainText('Shipped');
    await expect(results).not.toContainText('كريم عبد العزيز');
    await expect(results).not.toContainText('المعادي');
  });

  test('5. Corrupted orders show recovery guidance and preserve the original local record', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#featured-grid article')).toHaveCount(4);
    const malformed = 'INVALID_MALFORMED_JSON_{{[}}';
    await page.evaluate(raw => localStorage.setItem('stickify21_orders', raw),malformed);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/?lang=en#/checkout');
    await expect(page.locator('main').getByRole('alert')).toContainText('Local store data could not be opened');
    await expect(page.locator('#checkout-submit-btn')).toHaveCount(0);
    await page.goto('/admin.html');
    await expect(page.getByRole('alert').filter({hasText:'Local records could not be opened'})).toBeVisible();
    await expect(page.locator('#admin-dashboard-app')).toBeHidden();
    expect(await page.evaluate(()=>localStorage.getItem('stickify21_orders'))).toBe(malformed);
    expect(errors).toEqual([]);
  });

});
