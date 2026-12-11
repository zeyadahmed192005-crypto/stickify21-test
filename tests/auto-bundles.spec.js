import { test, expect } from '@playwright/test';
import { join } from 'node:path';

const products=['stk-anm-15','stk-anm-01','stk-6','stk-8','stk-anm-02'];
const checkpoints=new Set([3,5,7,10]);
const subtotal=count=>count<5?35*count:count<10?140+35*(count-5):245;
const money=(value,language)=>new Intl.NumberFormat(language==='ar'?'ar-EG':'en-EG',{
  style:'currency',currency:'EGP',maximumFractionDigits:2,minimumFractionDigits:0,
}).format(value);

for (const language of ['en','ar']) {
  test(`automatic bundles update through catalog, cart, and checkout in ${language}`,async({context,page})=>{
    const width=language==='ar'?390:1440;
    await page.setViewportSize({width,height:language==='ar'?844:1000});
    await page.goto('/?lang='+language+'#/catalog');
    if (language==='ar') await page.locator('[data-theme-toggle]').first().click();
    for (let count=1;count<=10;count++) {
      await page.goto('/#/product/'+products[(count-1)%products.length]);
      const product=page.locator('#product-detail-modal');
      await product.locator('[data-detail-size=medium]').click();
      await product.locator('[data-detail-finish=matte]').click();
      await product.locator('[onclick="addProductDetailToCart()"]').click();
      await page.locator('#cart-btn').click();
      const cart=page.locator('#cart-modal');
      const notice=cart.locator('.buy-auto-notice');
      await expect(notice.getByRole('status')).toContainText(language==='ar'
        ? count<5?/باقة الـ٥/:count<10?/اتطبّقت باقة الـ٥/:/اتطبّق خصم ٣٠٪/
        : count<5?/unlock the 5-pack/:count<10?/5-pack applied/:/10-pack discount applied/);
      if (count<10) {
        const left=(count<5?5:10)-count;
        await expect(notice.getByRole('status')).toContainText(language==='en'?new RegExp(left+' more sticker'):left===1?/استيكر واحد كمان/:new RegExp(left+' استيكرات كمان'));
      }
      await expect(notice.getByRole('progressbar')).toHaveAttribute('value',String(count));
      await expect(cart.locator('.buy-totals dd').first()).toHaveText(money(subtotal(count),language));
      await cart.locator('#cart-destination').selectOption('cairo');
      await expect(cart.locator('.buy-totals dd').last()).toHaveText(money(subtotal(count)+(subtotal(count)>200?0:35),language));
      await expect(cart.locator('.buy-auto-pack')).toHaveCount(count>=5?1:0);
      if (checkpoints.has(count) && process.env.STICKIFY_BUNDLE_SCREENSHOTS) {
        await expect(page.locator('#toast-container > *')).toHaveCount(0);
        await page.evaluate(()=>window.scrollTo(0,0));
        await page.screenshot({path:join(process.env.STICKIFY_BUNDLE_SCREENSHOTS,`cart-${width}px-${count}-stickers.png`),animations:'disabled'});
      }
    }
    await page.goto('/#/cart');
    await expect(page.locator('#cart-modal .buy-auto-notice')).toBeVisible();
    await page.locator('.buy-auto-pack details summary').click();
    await expect(page.locator('.buy-auto-pack .buy-bundle-contents li')).toHaveCount(10);
    await page.locator('.buy-auto-pack [data-buy-remove]').first().click();
    await expect(page.locator('#cart-modal .buy-totals dd').first()).toHaveText(money(280,language));
    await page.goto('/#/product/'+products[0]);
    await page.locator('[data-detail-size=medium]').click();
    await page.locator('[data-detail-finish=matte]').click();
    await page.locator('[onclick="addProductDetailToCart()"]').click();
    await page.goto('/#/checkout');
    await expect(page.locator('#buy-checkout-summary .buy-auto-notice')).toBeVisible();
    await expect(page.locator('#buy-checkout-summary .buy-totals dd').last()).toHaveText(money(245,language));
    const theme=page.locator('[data-theme-toggle]').first();
    await theme.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme',language==='en'?'dark':'light');
    await expect(page.locator('#buy-checkout-summary .buy-auto-notice')).toBeVisible();
    if (language==='en') {
      await context.grantPermissions(['clipboard-read','clipboard-write']);
      await page.locator('#buy-name').fill('Demo Guest');
      await page.locator('#buy-phone').fill('01000000001');
      await page.locator('#buy-city').fill('Cairo');
      await page.locator('#buy-address').fill('123 Demo Street');
      await page.locator('#checkout-submit-btn').click();
      await expect(page.locator('#order-confirmation-modal h1')).toHaveText('Demo order received');
      await page.getByRole('button',{name:'Copy WhatsApp order message'}).click();
      await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toContain('ANM-15');
      const [order]=await page.evaluate(()=>JSON.parse(localStorage.getItem('stickify21_orders')));
      expect(order.lines).toHaveLength(1);
      expect(order.lines[0]).toMatchObject({type:'pack',size:10,rawTotal:350,savings:105,packPrice:245});
      expect(order.lines[0].items).toHaveLength(10);
      expect(order.lines[0].items.map(item=>item.productId)).toEqual([...products.slice(1),...products,products[0]]);
      await page.getByRole('link',{name:'Track order',exact:true}).click();
      await page.locator('#buy-tracking-phone').fill('01000000001');
      await page.getByRole('button',{name:'Track order',exact:true}).click();
      await expect(page.locator('#buy-track-result .buy-bundle-contents li')).toHaveCount(10);
      await page.goto('/admin.html');
      await page.locator('#admin-pin-input').fill('2121');
      await page.locator('#admin-login-btn').click();
      await page.locator('#tab-btn-orders').click();
      await page.locator('button[onclick^="openOrderDetailModal"]').click();
      await expect(page.locator('#modal-items-container')).toContainText('ANM-15');
      await page.goto('/packing-slip.html?id='+order.id+'&lang=en');
      await expect(page.locator('.slip-pack-subitem')).toHaveCount(10);
    }
  });
}
