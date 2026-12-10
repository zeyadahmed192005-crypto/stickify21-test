import { test, expect } from '@playwright/test';
import { seedCheckout, fillDelivery, openAdmin } from './phase-historical-fixtures.js';

test.describe('Round 2 - Phase C: Language & Clean UI (R4, R9, A11)', () => {
  // Regex to detect standard unicode emojis and pictographs
  const EMOJI_REGEX = /[\u{1F300}-\u{1F5FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;

  test('R4: Storefront language switch persists, updates direction, and supports English checkout', async ({ page }) => {
    await seedCheckout(page,{lang:'ar'});
    await page.goto('/#/catalog');
    await expect(page.locator('html')).toHaveAttribute('lang','ar');
    await expect(page.locator('html')).toHaveAttribute('dir','rtl');
    await page.locator('#lang-toggle-btn').click();
    await expect(page.locator('html')).toHaveAttribute('lang','en');
    await expect(page.locator('html')).toHaveAttribute('dir','ltr');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang','en');
    await expect(page.locator('#products-grid article').first()).toContainText(/EGP/i);
    for (const width of [375,768,1280]) {
      await page.setViewportSize({width,height:800});
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(2);
    }
    await page.goto('/#/checkout');
    await expect(page.locator('#checkout-modal h1')).toHaveText('Guest checkout');
    await fillDelivery(page);
    await page.locator('#checkout-submit-btn').click();
    await expect(page.locator('#order-confirmation-modal h1')).toHaveText('Demo order received');
  });

  test('R9: Total Emoji & Decorative Purge, Clean SVG Outline Icons, and stripEmoji Utility', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#featured-grid article')).toHaveCount(4);

    // 1. Verify stripEmoji utility is globally exposed and works
    const testStripped = await page.evaluate(() => {
      if (typeof window.stripEmoji === 'function') {
        return window.stripEmoji('استيكر تجريبي 🔥 🚀 🍊 ✨ test 123');
      }
      return null;
    });
    expect(testStripped).toBe('استيكر تجريبي test 123');

    // 2. Scan rendered Storefront DOM for visible Unicode emojis
    const bodyText = await page.evaluate(() => document.body.innerText);
    const hasStoreEmoji = EMOJI_REGEX.test(bodyText);
    expect(hasStoreEmoji).toBeFalsy();

    // 3. Category cards must use clean outline SVGs instead of raw emoji icons
    const catIcons = await page.locator('#categories-cards-grid a').allInnerTexts();
    for (const text of catIcons) {
      expect(EMOJI_REGEX.test(text)).toBeFalsy();
    }

    // 4. Admin page must be free of emojis
    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });
    const adminPin = page.locator('#admin-pin-input');
    if (await adminPin.isVisible()) {
      await adminPin.fill('2121');
      await page.locator('#admin-login-btn').click();
    }
    await page.waitForSelector('#admin-dashboard-app:not(.hidden)');

    const adminBodyText = await page.evaluate(() => document.body.innerText);
    const hasAdminEmoji = EMOJI_REGEX.test(adminBodyText);
    expect(hasAdminEmoji).toBeFalsy();
  });

  test('A11: Admin publishes a bilingual policy explicitly and FAQs remain available', async ({ page }) => {
    await openAdmin(page,'policies');
    const policy = page.locator('#policy-editor');
    await policy.locator('[name=policy]').selectOption('privacy');
    await policy.locator('[name=contentEn]').fill('Synthetic owner-reviewed privacy fixture.');
    await policy.locator('[name=contentAr]').fill('نص تجريبي بعد مراجعة المالك.');
    await policy.getByRole('button',{name:'Save draft'}).click();
    await expect(policy.getByRole('status')).toContainText('Draft saved');
    const customer = await page.context().newPage();
    await customer.goto('/#/policies/privacy');
    await expect(customer.locator('#public-content')).toContainText('Awaiting owner approval');
    page.once('dialog', dialog => dialog.accept());
    await policy.getByRole('button',{name:'Publish policy',exact:true}).click();
    await expect(policy.getByRole('status')).toContainText('Published');
    await expect(customer.locator('#public-content')).toContainText('Synthetic owner-reviewed privacy fixture.');
    await customer.locator('#lang-toggle-btn').click();
    await expect(customer.locator('#public-content')).toContainText('نص تجريبي بعد مراجعة المالك.');
    await customer.goto('/#/faq');
    await customer.locator('#public-content summary').first().press('Enter');
    await expect(customer.locator('#public-content details').first()).toHaveAttribute('open','');
  });
});
