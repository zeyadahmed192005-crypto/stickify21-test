import { test, expect } from '@playwright/test';

test.describe('P2-2: Performance (100-Line Cart <300ms) & Admin 500-Order Pagination', () => {
  test('100 explicit cart lines render within 300 ms with accurate totals',async({page})=>{
    await page.goto('/');
    await page.locator('#featured-grid article').first().waitFor();
    await page.evaluate(()=>{
      const products=JSON.parse(localStorage.getItem('stickify21_products'));
      const items=products.filter(product=>product.type==='sticker' && product.price===35).slice(0,100);
      localStorage.setItem('stickify21_cart',JSON.stringify(items.map((product,index)=>({
        id:'perf-'+index,productId:product.id,nameEn:product.nameEn,sku:product.sku,category:product.category,
        type:'sticker',sizeKey:'medium',finish:'glossy',price:35,quantity:1,
      }))));
    });
    await page.goto('/#/cart');
    await page.reload();
    await expect(page.locator('[data-buy-index]')).toHaveCount(100);
    const stats=await page.evaluate(()=>{
      const start=performance.now();
      window.renderCart();
      return {ms:performance.now()-start,rows:document.querySelectorAll('[data-buy-index]').length};
    });
    console.log('100 cart lines:',stats.ms.toFixed(1)+' ms');
    expect(stats.ms).toBeLessThan(300);
    expect(stats.rows).toBe(100);
    await expect(page.locator('.buy-auto-pack')).toHaveCount(10);
    await expect(page.locator('.buy-summary .buy-totals dd').first()).toHaveText('EGP 2,450');
  });

  test('Admin with 500 orders paginates to 25/page, renders in < 500ms, and searches across all 500 orders', async ({ page }) => {
    await page.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });

    await page.evaluate(() => {
      const orders = [];
      const now = Date.now();
      for (let i = 0; i < 500; i++) {
        orders.push({
          id: `S21-PERF-${String(i).padStart(4, '0')}`,
          date: new Date(now - i * 60000).toISOString(),
          status: i % 2 === 0 ? 'confirmed' : 'preparing',
          customer: {
            name: `عميل رقم ${i}`,
            phone: `0101000${String(i).padStart(4, '0')}`,
            governorate: 'القاهرة',
            address: `شارع الاختبار ${i}`
          },
          payment: 'عند الاستلام (COD)',
          paymentMethod: 'cod',
          subtotal: 70,
          discount: 0,
          shippingCost: 35,
          total: 105,
          lines: [{ type: 'single', sku: 'DEV-01', name: 'Test', sizeKey: 'medium', finish: 'glossy', unitPrice: 35, quantity: 2, total: 70 }],
          statusHistory: [{ status: 'confirmed', timestamp: new Date(now - i * 60000).toISOString(), note: 'seed' }]
        });
      }
      localStorage.setItem('stickify21_orders', JSON.stringify(orders));
    });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.fill('#admin-pin-input', '2121');
    await page.click('#admin-login-btn');
    await page.waitForSelector('#admin-dashboard-app:not(.hidden)');

    await page.locator('#tab-btn-orders').click();
    await expect(page.locator('#orders-list-container')).toContainText('S21-PERF-0000');

    // Measure paginated renderOrders() speed & DOM card count
    const stats = await page.evaluate(() => {
      const t0 = performance.now();
      window.renderOrders();
      const elapsedMs = performance.now() - t0;
      const visibleOrderCards = document.querySelectorAll('#orders-list-container .order-status-badge').length;
      return { elapsedMs, visibleOrderCards };
    });

    console.log('500 admin orders:',stats.elapsedMs.toFixed(1)+' ms');
    expect(stats.elapsedMs, `500-order render took ${stats.elapsedMs.toFixed(1)}ms`).toBeLessThan(500);
    expect(stats.visibleOrderCards).toBeLessThanOrEqual(25);
    await expect(page.locator('#orders-pagination-bar')).toBeVisible();
    await expect(page.locator('#orders-pagination-bar')).toContainText('500');

    // Navigate to page 2
    await page.click('#orders-next-page-btn');
    await expect(page.locator('#orders-list-container')).toContainText('S21-PERF-0025');

    // Search for order #499 across all 500 orders
    await page.fill('#order-search-input', 'S21-PERF-0499');
    await expect(page.locator('#orders-list-container')).toContainText('S21-PERF-0499');
  });
});
