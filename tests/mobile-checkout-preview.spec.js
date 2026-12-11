import { test, expect } from '@playwright/test';

for (const lang of ['en','ar']) {
  for (const width of [320,390]) {
    test.describe(lang+' at '+width,()=>{
      test.use({ viewport:{width,height:780},isMobile:true,hasTouch:true });
      test('checkout repairs invalid coupons in place and keeps the transfer draft',async({page})=>{
        await page.goto('/?lang='+lang+'#/catalog');
        await page.locator('#products-grid .sticker-card').first().waitFor();
        await page.evaluate(()=>{
          const key='stickify21_settings';
          const settings=JSON.parse(localStorage.getItem(key));
          localStorage.setItem(key,JSON.stringify({...settings,electronicPaymentsConfigured:true,paymentAccounts:[
            {type:'instapay',handle:'audit-checkout@instapay',holder:'STICKIFY 21',active:true},
            {type:'vodafone_cash',number:'01000000000',holder:'STICKIFY 21',active:true},
          ]}));
          localStorage.setItem('stickify21_cart',JSON.stringify([{id:'qa',productId:'stk-anm-15',type:'sticker',sku:'ANM-15',
            category:'anime',nameEn:'Test sticker',quantity:1,sizeKey:'medium',finish:'matte',price:25}]));
          sessionStorage.setItem('stickify21_checkout_preferences',JSON.stringify({code:'INVALID-QA',destination:'cairo'}));
        });
        await page.reload();
        await page.goto('/?lang='+lang+'#/checkout');
        const fields={'buy-name':'Demo Guest','buy-phone':'01000000000','buy-city':'Cairo','buy-address':'Demo audit address',
          'buy-landmark':'Next to the store','buy-notes':'Leave a note'};
        for(const [id,value] of Object.entries(fields)) await page.locator('#'+id).fill(value);
        for(const method of ['instapay','vodafone']){
          await page.locator('#pay-'+method).check();
          await expect(page.locator('#buy-transfer')).toBeVisible();
          const dimensions=await page.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth]);
          expect(dimensions).toEqual([width,width]);
        }
        await page.locator('#buy-reference').fill('QA receipt ref');
        await page.locator('#checkout-receipt').setInputFiles('assets/_originals/catalog/ANM-15.png');
        await expect(page.locator('#buy-receipt-preview img')).toBeVisible();
        const receipt=await page.locator('#buy-receipt-preview img').getAttribute('src');
        const coupon=page.locator('#buy-checkout-coupon');
        await expect(coupon).toContainText('INVALID-QA');
        await expect(coupon).toContainText(lang==='en'?/invalid or unavailable/i:/غير صالح|غير متاح/);
        await expect(page.locator('#checkout-submit-btn')).toBeDisabled();
        await coupon.locator('[data-checkout-edit-coupon]').click();
        const input=coupon.locator('input');
        await expect(input).toBeFocused();
        await input.fill('STICKIFY10');
        await input.press('Enter');
        await expect(coupon.locator('#buy-checkout-coupon-error')).toHaveText(lang==='en'
          ?'Eligible items do not meet the minimum for this code.'
          :'المنتجات المؤهلة ماوصلتش للحد الأدنى للكود.');
        await coupon.locator('[data-checkout-remove-coupon]').click();
        await expect(coupon).toBeHidden();
        await expect(page.locator('#checkout-submit-btn')).toBeEnabled();
        await expect(page.locator('#pay-vodafone')).toBeChecked();
        await expect(page.locator('#buy-reference')).toHaveValue('QA receipt ref');
        await expect(page.locator('#buy-destination')).toHaveValue('cairo');
        for(const [id,value] of Object.entries(fields)) await expect(page.locator('#'+id)).toHaveValue(value);
        await expect(page.locator('#buy-receipt-preview img')).toHaveAttribute('src',receipt);
      });

      test('mobile notices replace one another and stay out of the total and checkout controls',async({page})=>{
        await page.goto('/?lang='+lang+'#/product/stk-anm-15');
        await page.locator('[data-detail-size=medium]').click();
        await page.locator('[data-detail-finish=matte]').click();
        await page.locator('[onclick="addProductDetailToCart()"]').click();
        await page.goto('/?lang='+lang+'#/cart');
        await page.evaluate(async()=>{
          const {showToast}=await import('/app.js');
          showToast('First mobile notice');
          showToast('Latest mobile notice');
        });
        const toast=page.locator('#toast-container');
        await expect(toast.locator(':scope > *')).toHaveCount(1);
        await expect(toast).toContainText('Latest mobile notice');
        expect(await toast.evaluate(e=>getComputedStyle(e).position)).toBe('static');
        const buttonsAndTotal=page.locator('#cart-modal .buy-summary a[href="#/checkout"], #cart-modal .buy-totals dd:last-child');
        await expect(buttonsAndTotal).toHaveCount(2);
        const toastBottom=await toast.evaluate(e=>e.getBoundingClientRect().bottom);
        for(const element of await buttonsAndTotal.all()) {
          await expect(element).toBeVisible();
          expect(await element.evaluate(e=>e.getBoundingClientRect().top)).toBeGreaterThan(toastBottom);
        }
      });
    });
  }
}
