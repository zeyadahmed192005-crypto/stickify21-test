import { test, expect } from '@playwright/test';
import { seedCheckout, fillDelivery, savedOrders } from './phase-historical-fixtures.js';

test.describe('Phase 3 Acceptance Tests', () => {

  test('1. A product deep link requires explicit options and writes the priced quantity to the cart', async ({ page }) => {
    await page.goto('/#/product/stk-1');
    const detail = page.locator('#product-detail-modal');
    const purchase = detail.getByRole('button',{name:'Add to Cart'});
    await expect(detail).toBeVisible();
    await expect(purchase).toBeDisabled();
    await detail.locator('[data-detail-size=large]').click();
    await detail.locator('[data-detail-finish=matte]').click();
    await detail.getByRole('button',{name:'Increase quantity'}).click();
    await expect(detail.locator('#product-detail-total-price')).toHaveText('EGP 100');
    await purchase.click();
    await expect(detail).toBeHidden();
    await expect(page.locator('#cart-modal .buy-line-price')).toHaveText('EGP 100');
  });

  test('2. Checkout quotes the selected governorate and supports all 27 destinations', async ({ page }) => {
    await seedCheckout(page);
    await page.goto('/#/checkout');
    const destination = page.locator('#buy-destination');
    const summary = page.locator('#buy-checkout-summary .buy-totals');
    await expect(destination.locator('option[value]:not([value=""])')).toHaveCount(27);
    for (const [id, rate] of [['alexandria',45],['matrouh',75],['cairo',35]]) {
      await destination.selectOption(id);
      await expect(summary.locator('dt').filter({hasText:/^Shipping$/}).locator('+ dd')).toHaveText('EGP '+rate);
    }
  });

  test('3. Enabled electronic payments show their configured destination and instructions', async ({ page }) => {
    await seedCheckout(page,{settings:{electronicPaymentsConfigured:true,paymentAccounts:[
      {type:'instapay',active:true,handle:'demo-regression@sample',instructionsEn:'Demo InstaPay directions'},
      {type:'vodafone_cash',active:true,number:'01000000002',instructionsEn:'Demo Vodafone directions'}
    ]}});
    await page.goto('/#/checkout');
    await expect(page.locator('#pay-cod')).toBeChecked();
    const transfer = page.locator('#buy-transfer');
    await expect(transfer).toBeHidden();
    await page.locator('#pay-instapay').check();
    await expect(transfer).toContainText('demo-regression@sample');
    await expect(transfer).toContainText('Demo InstaPay directions');
    await page.locator('#pay-vodafone').check();
    await expect(transfer).toContainText('01000000002');
    await expect(transfer).toContainText('Demo Vodafone directions');
  });

  test('4. Playground switches neutral surfaces and keeps the selected design', async ({ page }) => {
    await page.goto('/#/preview');
    await page.locator('[data-preview-product=stk-anm-15]').click();
    for (const surface of ['laptop','book','phone','bottle','notebook']) {
      await page.locator('#studio-preview-surface').selectOption(surface);
      await expect(page.locator('#studio-preview-board')).toHaveAttribute('data-surface',surface);
      await expect(page.locator('#studio-placed-sticker')).toBeVisible();
    }
  });

  test('5. Custom print prices follow owner-configured volume tiers without a default quote', async ({ page }) => {
    await page.goto('/#/custom-print');
    const result = await page.evaluate(async () => {
      const {quotePrint} = await import('/src/domain/studios.js');
      const order = {width:8,height:4,material:'Vinyl',cut:'die-cut',finish:'matte',artworkId:'fixture-art'};
      const tiers = [[10,2000],[50,1500],[100,1000]].map(([min,unit]) => ({min,unit}));
      const settings = {minWidth:1,maxWidth:20,minHeight:1,maxHeight:20,paymentMethods:['instapay'],
        rules:[{material:'Vinyl',cut:'die-cut',finish:'matte',tiers}]};
      return {
        missing:quotePrint({...order,quantity:10},{}),
        configured:[10,49,50,99,100].map(quantity => quotePrint({...order,quantity},settings))
      };
    });
    expect(result.missing.ok).toBe(false);
    expect(result.configured.map(quote => quote.total)).toEqual([20000,98000,75000,148500,100000]);
  });

  test('6. Guest tracking verifies the phone and displays the timeline without delivery details', async ({ page }) => {
    await seedCheckout(page);
    await page.goto('/#/checkout');
    await fillDelivery(page);
    await page.locator('#checkout-submit-btn').click();
    await expect(page.locator('#order-confirmation-modal h1')).toHaveText('Demo order received');
    const [order] = await savedOrders(page);
    await page.goto('/#/track/' + order.id);
    await expect(page.locator('#buy-tracking-id')).toHaveValue(order.id);
    const result = page.locator('#buy-track-result');
    await expect(result).toBeEmpty();
    await page.locator('#buy-tracking-phone').fill('01000000001');
    await page.locator('#buy-track-form [type=submit]').click();
    await expect(result).toContainText(order.id);
    await expect(result.locator('.buy-timeline')).toContainText('Pending');
    await expect(result).not.toContainText('42 Private Demo Lane');
  });

});
