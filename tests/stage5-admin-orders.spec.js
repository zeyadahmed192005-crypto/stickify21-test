import { test, expect } from '@playwright/test';

test('admin sorts stored orders and keeps private notes out of tracking', async ({ page }) => {
  await page.goto('/index.html');
  await page.evaluate(() => {
    const customer = { name: 'Demo', phone: '01000000001' };
    const base = { demoCheckout: true, status: 'pending', customer, paymentMethod: 'cod', date: '2026-01-01' };
    localStorage.setItem('stickify21_orders', JSON.stringify([
      { ...base, id: 'S21-SMALL', total: 12.50, lines: [{ type: 'custom_print', nameEn: 'Custom sticker print',
        sku: 'CUSTOM-PRINT', total: 12.50, quantity: 1, custom: { width: 3, height: 4, printQuantity: 10,
          material: 'Vinyl', finish: 'matte', cut: 'die-cut', artworkName: 'sample.png' } }] },
      { ...base, id: 'S21-LARGE', total: 65.25, paymentMethod: 'instapay',
        paymentDetails: { status: 'under_review', proofAttached: true } },
      { ...base, id: 'S21-PAID', status: 'completed', total: 30.75, paymentVerified: true },
      { ...base, id: 'S21-CANCELLED', status: 'cancelled', total: 60.45 },
    ]));
  });
  await page.goto('/admin.html');
  await page.locator('#admin-pin-input').fill('2121');
  await page.locator('#admin-login-btn').click();
  await page.locator('#tab-btn-orders').click();
  await page.locator('#order-sort').selectOption('total-desc');
  await expect(page.locator('#orders-list-container > div').first()).toContainText('S21-LARGE');
  await page.locator('#order-search-input').fill('small');
  await page.locator('button[onclick^="openOrderDetailModal"]').click();
  await expect(page.locator('#modal-items-container')).toContainText('3 × 4 cm');
  await expect(page.locator('#modal-items-container')).toContainText('sample.png');
  await page.locator('#modal-internal-note-input').fill('Private packing note');
  await page.locator('#modal-internal-note-save').click();
  await expect(page.locator('#modal-internal-notes')).toContainText('Private packing note');
  const exposed = await page.evaluate(async () => {
    const { safeTrackingView } = await import('/src/domain/commerce.js');
    const order = JSON.parse(localStorage.getItem('stickify21_orders')).find(row => row.id === 'S21-SMALL');
    if (!order.internalNotes?.length) throw Error('Private note was not stored');
    return JSON.stringify(safeTrackingView(order));
  });
  expect(exposed).not.toContain('Private packing note');
  const slip = await page.context().newPage();
  await slip.goto(await page.locator('#modal-print-slip-link').evaluate(link => link.href));
  await expect(slip.locator('.packing-slip-sheet')).toContainText('sample.png');
  await expect(slip.locator('.packing-slip-sheet')).not.toContainText('Private packing note');
  await slip.close();
  await page.locator('#order-detail-modal button[onclick="closeOrderDetailModal()"]').click();
  await page.locator('#tab-btn-dashboard').click();
  await expect(page.locator('#metric-total-orders')).toHaveText('4');
  await expect(page.locator('#metric-order-value')).toContainText('108.50');
  await expect(page.locator('#metric-total-revenue')).toContainText('30.75');
  await expect(page.locator('#metric-pending-payments')).toHaveText('1');
});
