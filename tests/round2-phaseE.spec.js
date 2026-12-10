import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test.describe('Round 2 - Phase E: Recommendations, Hardening & Power Tools', () => {

  test('A1: Stale backup reminder provides a one-click backup and clears after download', async ({ page }) => {
    // 1. Open admin and log in
    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });
    if (await page.locator('#admin-lock-screen').isVisible()) {
      await page.fill('#admin-pin-input', '2121');
      await page.locator('#admin-login-btn').click();
    }
    await page.waitForSelector('#admin-dashboard-app:not(.hidden)');

    // Simulate stale backup date (5 days ago)
    await page.evaluate(() => {
      const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
      localStorage.setItem('stickify21_last_backup_date', fiveDaysAgo);
    });
    await page.reload();
    await page.waitForSelector('#admin-dashboard-app:not(.hidden)');

    // Backup reminder banner must be visible
    const reminderBanner = page.locator('#backup-reminder-banner');
    await expect(reminderBanner).toBeVisible();
    await expect(reminderBanner).toContainText('Last backup was 5 days ago.');

    const downloading=page.waitForEvent('download');
    await page.locator('#download-backup-now-btn').click();
    const download=await downloading;
    expect(download.suggestedFilename()).toMatch(/stickify21.*\.json$/i);
    const backup=JSON.parse(await readFile(await download.path(),'utf8'));
    expect(backup.app).toBe('STICKIFY 21');
    expect(backup.products.length).toBeGreaterThan(0);

    // Banner should disappear after backup
    await expect(reminderBanner).toBeHidden();

    // Verify last backup date was updated to today
    const lastBackup = await page.evaluate(() => localStorage.getItem('stickify21_last_backup_date'));
    expect(lastBackup).toBeTruthy();
    const backupDate = new Date(lastBackup);
    expect(Date.now() - backupDate.getTime()).toBeLessThan(60000);
  });

  test('A5: Admin Duplicate Product and Bulk Actions with 10s Undo', async ({ page }) => {
    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });
    if (await page.locator('#admin-lock-screen').isVisible()) {
      await page.fill('#admin-pin-input', '2121');
      await page.locator('#admin-login-btn').click();
    }
    await page.waitForSelector('#admin-dashboard-app:not(.hidden)');

    // Navigate to Catalog tab
    await page.click('#tab-btn-products');
    await page.waitForSelector('#products-table-body tr');

    const initialRowCount = await page.locator('#products-table-body tr').count();

    // 1. Test Duplicate Product
    const firstRow = page.locator('#products-table-body tr').first();
    const originalName = await firstRow.locator('.product-name-cell').innerText();
    
    // Click duplicate button on first row
    const duplicateBtn = firstRow.locator('button[data-action="duplicate"]');
    await duplicateBtn.click();

    // Wait for row count to increase by 1
    await expect(page.locator('#products-table-body tr')).toHaveCount(initialRowCount + 1);
    
    // Verify duplicated product has "(نسخة)" in title
    const copyRow = page.locator('#products-table-body tr').filter({ hasText: 'نسخة' }).first();
    await expect(copyRow).toBeVisible();

    // 2. Test Bulk Selection and Actions
    // Select first 2 products via checkboxes
    const checkboxes = page.locator('.product-select-chk');
    await checkboxes.nth(0).check();
    await checkboxes.nth(1).check();

    // Bulk actions bar should appear
    const bulkBar = page.locator('#bulk-actions-bar');
    await expect(bulkBar).toBeVisible();
    await expect(bulkBar).toContainText('تم تحديد 2');

    // Test Bulk Price Change by +10%
    await page.click('#bulk-price-adjust-btn');
    await page.fill('#bulk-price-percent-input', '10');
    await page.click('#apply-bulk-price-btn');

    // Undo toast should appear with 10s countdown
    const undoToast = page.locator('#bulk-undo-toast');
    await expect(undoToast).toBeVisible();
    await expect(undoToast).toContainText('تراجع');

    // Click Undo
    await undoToast.locator('button:has-text("تراجع")').click();
    await expect(undoToast).toBeHidden();
  });

  test('A8 & A9: Dashboard summary with date range filter and Stock alerts', async ({ page }) => {
    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });
    if (await page.locator('#admin-lock-screen').isVisible()) {
      await page.fill('#admin-pin-input', '2121');
      await page.locator('#admin-login-btn').click();
    }
    await page.waitForSelector('#admin-dashboard-app:not(.hidden)');

    // Ensure we are on Dashboard tab
    await page.click('#tab-btn-dashboard');

    // Check presence of Summary Analytics card with date range filter
    const summaryCard = page.locator('#dashboard-analytics-summary');
    await expect(summaryCard).toBeVisible();

    const dateFilter = page.locator('#dashboard-date-range');
    await expect(dateFilter).toBeVisible();

    // Verify key metrics exist: Orders, Revenue, Best Sellers, Pending Payment
    await expect(page.locator('#metric-total-orders')).toBeVisible();
    await expect(page.locator('#metric-total-revenue')).toBeVisible();
    await expect(page.locator('#metric-pending-payments')).toBeVisible();
    await expect(page.locator('#metric-order-value')).toBeVisible();
    await expect(page.locator('#missing-prices-count')).toBeVisible();

    // Switch date range to 'week' and verify metric update without error
    await dateFilter.selectOption('week');
    await expect(dateFilter).toHaveValue('week');
    await expect(page.locator('#metric-total-orders')).toBeVisible();

    // Check Stock alerts card
    const stockAlerts = page.locator('#dashboard-stock-alerts');
    await expect(stockAlerts).toBeVisible();
  });

  test('A10 & A12: Favorites, Arabic search normalization, tags and recent views persist in the storefront', async ({ page }) => {
    await page.goto('/?lang=ar#/catalog');
    const catalog = page.locator('#products-grid');
    const search = page.locator('#search-input');
    await search.fill('برمجه');
    await expect(catalog.locator('[data-product-id=stk-anm-15]')).toHaveCount(0);
    await expect(catalog.locator('[data-product-id=stk-1]')).toBeVisible();
    await search.fill('');
    await expect(catalog.locator('article')).toHaveCount(24);
    await expect.poll(()=>page.locator('#tag-filter-chips button').count()).toBeGreaterThan(1);
    const card = catalog.locator('[data-product-id=stk-anm-15]');
    await card.locator('[data-favorite]').click();
    await expect(card.locator('[data-favorite]')).toHaveAttribute('aria-pressed','true');
    await page.locator('#wishlist-nav-btn').click();
    await expect(catalog.locator('article')).toHaveCount(1);
    await expect(card).toBeVisible();
    await card.locator('h3 a').click();
    await expect(page.locator('#product-detail-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.goto('/#/');
    await page.reload();
    await expect(page.locator('#recently-viewed-track article[data-product-id=stk-anm-15]')).toHaveCount(1);
    await expect(page.locator('#recently-viewed-section')).toBeVisible();
    await page.goto('/#/recently-viewed');
    await expect(page.locator('#recently-viewed-track article[data-product-id=stk-anm-15]')).toBeVisible();
    await expect(page.locator('#store-home')).toBeHidden();
  });

  test('A13, A15, A17: Storage meter, Production Aggregate print, and Admin Theme toggle', async ({ page }) => {
    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });
    if (await page.locator('#admin-lock-screen').isVisible()) {
      await page.fill('#admin-pin-input', '2121');
      await page.locator('#admin-login-btn').click();
    }
    await page.waitForSelector('#admin-dashboard-app:not(.hidden)');

    // 1. Admin Theme toggle (A17)
    const themeToggle = page.locator('#admin-theme-toggle');
    await expect(themeToggle).toBeVisible();
    await themeToggle.click();
    // Verify dark class toggled on body or html
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    await expect(themeToggle).toHaveAttribute('aria-pressed','true');
    // Click again to toggle back
    await themeToggle.click();

    // 2. Storage meter in Settings tab (A13)
    await page.click('#tab-btn-settings');
    const storageMeter = page.locator('#storage-usage-meter');
    await expect(storageMeter).toBeVisible();
    await expect(storageMeter).toContainText(/KB|MB|بايت|كيلوبايت/i);

    // 3. Production Aggregate Print Summary (A15)
    await page.click('#tab-btn-orders');
    const aggregateBtn = page.locator('#open-production-summary-btn');
    await expect(aggregateBtn).toBeVisible();
    await aggregateBtn.click();

    // Production summary modal should open displaying grouped sticker sizes
    const prodModal = page.locator('#production-summary-modal');
    await expect(prodModal).toBeVisible();
    await expect(prodModal.getByRole('heading',{name:'Print quantities'})).toBeVisible();
    await prodModal.locator('button[onclick="closeProductionSummaryModal()"]').click();
    await expect(prodModal).toBeHidden();
  });

});
