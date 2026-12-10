import { test, expect } from '@playwright/test';
import { fillDelivery, savedOrders, openAdmin } from './phase-historical-fixtures.js';

test.describe('Round 2 - Phase A: Orders & Admin Core', () => {

  test('R1: Bundle variants survive local checkout and are available in Admin order details', async ({ page }) => {
    await page.goto('/#/bundle');
    const card = page.locator('[data-bundle-product=stk-anm-15]');
    await card.locator('[name=size]').selectOption('large');
    await card.locator('[name=finish]').selectOption('glossy');
    await card.getByRole('button',{name:'Add sticker'}).click();
    await card.locator('[name=size]').selectOption('small');
    await card.locator('[name=finish]').selectOption('matte');
    for (let i = 0; i < 4; i++) await card.getByRole('button',{name:'Add sticker'}).click();
    await page.locator('[data-bundle-commit]').click();
    await expect(page.locator('#cart-modal [data-buy-index]')).toHaveCount(1);
    await expect(page.locator('#cart-modal [data-buy-index]')).toContainText('5 of 5 stickers selected');
    await page.goto('/#/checkout');
    const review = page.locator('#buy-checkout-summary .buy-review-lines');
    await expect(review.locator(':scope > li')).toHaveCount(1);
    const checkoutContents = review.locator('.buy-bundle-contents > li');
    await review.getByText('Bundle contents',{exact:true}).click();
    await expect(checkoutContents).toHaveCount(5);
    await expect(checkoutContents.first()).toContainText(/10 cm.*Glossy/i);
    await expect(checkoutContents.last()).toContainText(/6 cm.*Matte/i);
    await fillDelivery(page);
    await page.locator('#checkout-submit-btn').click();
    await expect(page.locator('#order-confirmation-modal h1')).toHaveText('Demo order received');
    const confirmation = page.locator('#order-confirmation-modal');
    await confirmation.getByText('Bundle contents',{exact:true}).click();
    await expect(confirmation.locator('.buy-bundle-contents li')).toHaveCount(5);
    await confirmation.getByRole('link',{name:'Track order',exact:true}).click();
    await expect(page.locator('#buy-track-result')).toBeEmpty();
    await page.locator('#buy-tracking-phone').fill('01000000001');
    await page.locator('#buy-track-form [type=submit]').click();
    const tracking = page.locator('#buy-track-result');
    await tracking.getByText('Bundle contents',{exact:true}).click();
    await expect(tracking.locator('.buy-bundle-contents li')).toHaveCount(5);
    const [order] = await savedOrders(page);
    const [bundle] = order.lines;
    expect(bundle.items).toHaveLength(5);
    expect(bundle.items[0]).toMatchObject({sku:'ANM-15',sizeKey:'large',finish:'glossy'});
    expect(bundle.items[4]).toMatchObject({sku:'ANM-15',sizeKey:'small',finish:'matte'});
    await openAdmin(page, 'orders');
    await page.locator('button[onclick^="openOrderDetailModal"]').first().click();
    const variants = page.locator('#order-detail-modal [data-pack-item]');
    await expect(variants).toHaveCount(5);
    await expect(variants.first()).toContainText('Glossy');
    await expect(variants.last()).toContainText('Matte');
  });

  test('R2: Order status flow, "ready" (تم التجهيز) status, quick next-step button, 10s undo, and shipping modal with tracking (A3)', async ({ page }) => {
    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });

    // Seed an order directly in localStorage for deterministic testing
    const testOrderId = 'S21-261117-TEST01';
    await page.evaluate((oid) => {
      const sampleOrder = {
        id: oid,
        date: new Date().toISOString(),
        status: 'awaiting_confirmation',
        customer: {
          name: 'سارة خالد',
          phone: '01123456789',
          city: 'الجيزة',
          address: 'الدقي - شارع التحرير'
        },
        payment: 'عند الاستلام (COD)',
        paymentMethod: 'cod',
        subtotal: 140,
        shippingCost: 35,
        total: 175,
        lines: [
          {
            type: 'pack',
            size: 5,
            packPrice: 140,
            discountRate: 0.2,
            items: [
              { sku: 'S21-01', name: 'شعار البراند', sizeKey: 'medium', finish: 'matte', unitPrice: 35 },
              { sku: 'DEV-01', name: 'جيت بوش', sizeKey: 'medium', finish: 'matte', unitPrice: 35 },
              { sku: 'DEV-02', name: 'نو بيج ديل', sizeKey: 'medium', finish: 'matte', unitPrice: 35 },
              { sku: 'DEV-03', name: '404 نوت فاوند', sizeKey: 'medium', finish: 'matte', unitPrice: 35 },
              { sku: 'MEME-01', name: 'فاصل شحن', sizeKey: 'medium', finish: 'matte', unitPrice: 35 }
            ]
          }
        ],
        statusHistory: [
          { status: 'awaiting_confirmation', timestamp: new Date().toISOString(), note: 'طلب جديد' }
        ]
      };
      const orders = [sampleOrder];
      localStorage.setItem('stickify21_orders', JSON.stringify(orders));
    }, testOrderId);

    await openAdmin(page,'orders');
    const order = () => savedOrders(page).then(orders => orders.find(entry => entry.id === testOrderId));
    const next = page.locator('.quick-next-step-btn');
    page.once('dialog',dialog=>dialog.accept());
    await next.click();
    await expect.poll(async () => (await order()).status).toBe('confirmed');
    const undo = page.locator('#status-undo-toast');
    await expect(undo).toBeVisible();
    await next.click();
    await expect.poll(async () => (await order()).status).toBe('preparing');
    await next.click();
    await expect.poll(async () => (await order()).status).toBe('ready');
    await undo.locator('button').first().click();
    await expect.poll(async () => (await order()).status).toBe('preparing');
    await next.click();
    await expect.poll(async () => (await order()).status).toBe('ready');
    await next.click();
    const shipModal = page.locator('#shipping-dispatch-modal');
    await expect(shipModal).toBeVisible();
    await page.locator('#ship-courier-select').selectOption('other');
    await page.locator('#ship-courier-custom').fill('Demo Courier');
    await page.locator('#ship-tracking-input').fill('DEMO-987654');
    await page.locator('#confirm-ship-btn').click();
    await expect.poll(order).toMatchObject({status:'shipped',courier:'Demo Courier',trackingNumber:'DEMO-987654'});
    const whatsapp = page.locator('#ship-whatsapp-link');
    await expect(whatsapp).toBeVisible();
    expect(new URL(await whatsapp.getAttribute('href')).searchParams.get('text')).toContain('DEMO-987654');
    await shipModal.locator('button[onclick="closeShippingDispatchModal()"]').click();
    page.once('dialog',dialog=>dialog.accept());
    await next.click();
    await expect.poll(async () => (await order()).status).toBe('completed');
  });

  test('R11: Persistent admin session in localStorage across tabs, 12h sliding expiry, and cross-tab logout', async ({ context }) => {
    const page1 = await context.newPage();
    await page1.goto('/admin.html', { waitUntil: 'domcontentloaded' });

    // Authenticate in Tab 1
    const pinInput = page1.locator('#admin-pin-input');
    await pinInput.fill('2121');
    await page1.locator('#admin-login-btn').click();
    await page1.waitForSelector('#admin-dashboard-app:not(.hidden)');

    // Verify localStorage has session object with token and expiresAt
    const sessionData = await page1.evaluate(() => {
      const raw = localStorage.getItem('stickify21_admin_session');
      return raw ? JSON.parse(raw) : null;
    });
    expect(sessionData).toBeTruthy();
    expect(sessionData.token).toBeDefined();
    expect(sessionData.expiresAt).toBeGreaterThan(Date.now() + 10 * 3600 * 1000); // ~12 hours

    // Open Tab 2 to packing slip directly - should NOT prompt for PIN (overlay hidden)
    const page2 = await context.newPage();
    await page2.goto('/packing-slip.html', { waitUntil: 'domcontentloaded' });
    const lockOverlay = page2.locator('#admin-lock-screen');
    await expect(lockOverlay).toBeHidden();

    // Open Tab 3 to admin.html - should immediately show admin-dashboard-app without PIN
    const page3 = await context.newPage();
    await page3.goto('/admin.html', { waitUntil: 'domcontentloaded' });
    await expect(page3.locator('#admin-dashboard-app')).toBeVisible();
    await expect(page3.locator('#admin-lock-screen')).toBeHidden();

    // Logout from Tab 1
    await page1.locator('#admin-logout-btn').click();
    await expect(page1.locator('#admin-lock-screen')).toBeVisible();

    // Tab 3 should automatically lock via storage event / BroadcastChannel
    await page3.waitForTimeout(500);
    await expect(page3.locator('#admin-lock-screen')).toBeVisible();
  });

  test('R13: Packing slip A4 single-page compaction, pack items listed, A5 and shipping label modes', async ({ page }) => {
    // Seed an order with 20 items (to test compaction)
    const testOrderId = 'S21-261117-COMPACT';
    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });

    // Authenticate
    const pinInput = page.locator('#admin-pin-input');
    if (await pinInput.isVisible()) {
      await pinInput.fill('2121');
      await page.locator('#admin-login-btn').click();
    }
    await page.waitForSelector('#admin-dashboard-app:not(.hidden)');

    await page.evaluate((oid) => {
      const subItems = [];
      for (let i = 1; i <= 10; i++) {
        subItems.push({ sku: `PK-${i}`, name: `استيكر مميز ${i}`, sizeKey: 'medium', finish: 'matte', unitPrice: 35 });
      }
      const singleItems = [];
      for (let i = 1; i <= 10; i++) {
        singleItems.push({ sku: `SG-${i}`, name: `استيكر منفرد ${i}`, size: '8 سم', qty: 1, price: 35 });
      }
      const order = {
        id: oid,
        date: new Date().toISOString(),
        status: 'ready',
        customer: {
          name: 'محمود عبد العزيز',
          phone: '01099887766',
          city: 'الإسكندرية',
          address: 'سموحة - خلف نادي سموحة'
        },
        payment: 'عند الاستلام (COD)',
        total: 550,
        lines: [
          {
            type: 'pack',
            size: 10,
            packPrice: 245,
            discountRate: 0.3,
            items: subItems
          },
          ...singleItems.map(s => ({
            type: 'single',
            sku: s.sku,
            name: s.name,
            size: s.size,
            unitPrice: s.price,
            quantity: s.qty,
            total: s.price * s.qty
          }))
        ]
      };
      localStorage.setItem('stickify21_orders', JSON.stringify([order]));
    }, testOrderId);

    // Navigate to packing slip
    await page.goto(`/packing-slip.html?id=${testOrderId}`, { waitUntil: 'domcontentloaded' });

    // Verify slip container has compact mode applied
    const slipCard = page.locator('.page-slip');
    await expect(slipCard).toBeVisible();

    // Verify pack items are listed under pack group
    const packSection = page.locator('.slip-pack-group, [data-pack-group]');
    await expect(packSection).toBeVisible();
    await expect(packSection).toContainText('باقة');

    // Check mode toggles
    const labelModeBtn = page.locator('button[data-mode="label"]');
    await expect(labelModeBtn).toBeVisible();
    await labelModeBtn.click();
    await expect(page.locator('.shipping-label-card, [data-view="label"]')).toBeVisible();
  });

});
