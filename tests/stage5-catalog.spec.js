import {expect,test} from '@playwright/test';

async function signIn(page,tab) {
  await page.goto('/admin.html');
  await page.locator('#admin-pin-input').fill('2121');
  await page.locator('#admin-login-btn').click();
  await page.locator('#tab-btn-'+tab).click();
}

test('price matrix previews and publishes the exact variant through the live cart',async({page,context})=>{
  await signIn(page,'pricing');
  const pricing=page.locator('#catalog-pricing-settings');
  await pricing.locator('[data-catalog-price-sample]').selectOption('stk-anm-15');
  await pricing.locator('[data-catalog-price="medium:glossy"]').fill('52.75');
  await expect(pricing.locator('[data-catalog-price-preview]')).toContainText('52.75');
  await pricing.getByRole('button',{name:'Save prices'}).click();
  await expect(pricing.locator('[data-catalog-price-status]')).toHaveText('Prices saved.');
  const storefront=await context.newPage();
  await storefront.goto('/#/product/stk-anm-15');
  await storefront.locator('[data-detail-size="medium"]').click();
  await storefront.locator('[data-detail-finish="glossy"]').click();
  await expect(storefront.locator('#product-detail-total-price')).toContainText('52.75');
  await storefront.getByRole('button',{name:'Add to Cart',exact:true}).click();
  await storefront.goto('/#/cart');
  await expect(storefront.locator('#cart-modal')).toContainText('52.75');
  await pricing.locator('[data-catalog-price="medium:glossy"]').fill('54');
  await pricing.getByRole('button',{name:'Save prices'}).click();
  await expect(pricing.locator('[data-catalog-price-status]')).toHaveText('Prices saved.');
  await storefront.reload();
  await expect(storefront.locator('#cart-modal')).toContainText('price changed');
});

test('product edits retain legacy fields, and archive can be restored',async({page,context})=>{
  await signIn(page,'products');
  const baseline=await page.evaluate(()=>JSON.parse(localStorage.getItem('stickify21_products')).find(item=>item.sku==='ANM-15'));
  await page.locator('#admin-product-search').fill('ANM-15');
  const row=page.locator('#products-table-body tr').filter({hasText:'#ANM-15'});
  await row.getByRole('button',{name:'Edit',exact:true}).click();
  const modal=page.locator('#product-modal');
  await modal.locator('[name=prod-size][value=small]').uncheck();
  await modal.locator('#prod-stock-quantity').fill('0');
  await expect(modal.locator('#prod-publish-preview')).toHaveText('Out of stock');
  await modal.getByRole('button',{name:'Save product',exact:true}).click();
  await expect(modal).toBeHidden();
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('stickify21_products')).find(item=>item.sku==='ANM-15'));
  expect(stored).toMatchObject({id:baseline.id,subCategory:baseline.subCategory,stockQuantity:0,price:baseline.price});
  expect(stored.sizes).not.toContain('small');
  await row.getByRole('button',{name:'Archive',exact:true}).click();
  await expect(row.getByRole('button',{name:'Restore',exact:true})).toBeVisible();
  const store=await context.newPage();
  await store.goto('/#/catalog?q=ANM-15');
  await expect(store.locator('#products-grid [data-product-id=stk-anm-15]')).toHaveCount(0);
  await row.getByRole('button',{name:'Restore',exact:true}).click();
  await expect(store.locator('#products-grid [data-product-id=stk-anm-15]')).toHaveCount(1);
});

test('hiding a category preserves products and coupons can be edited or disabled',async({page,context})=>{
  await signIn(page,'categories');
  const category=page.locator('#categories-list-container > div').filter({hasText:'id: anime'});
  await category.getByRole('button',{name:'Hide',exact:true}).click();
  await expect(category.getByRole('button',{name:'Show',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('stickify21_products')).some(item=>item.category==='anime'))).toBe(true);
  const store=await context.newPage();
  await store.goto('/#/catalog?category=anime');
  await expect(store.locator('#categories-cards-grid a[href*="category=anime"]')).toHaveCount(0);
  await category.getByRole('button',{name:'Show',exact:true}).click();
  await expect(store.locator('#category-pills-container a[href*="category=anime"]')).toBeVisible();

  await page.locator('#tab-btn-coupons').click();
  await page.getByLabel('Coupon code').fill('CATTEST');
  await page.locator('#coupon-percent-input').fill('20');
  await page.locator('#coupon-form').getByRole('button',{name:'Save coupon'}).click();
  const coupon=page.locator('#coupons-list-container > div').filter({hasText:'CATTEST'});
  await expect(coupon).toContainText('Active');
  await coupon.getByRole('button',{name:'Edit',exact:true}).click();
  await page.locator('#coupon-expires-input').fill('2000-01-01');
  await page.locator('#coupon-form').getByRole('button',{name:'Save coupon'}).click();
  await expect(coupon).toContainText('Expired');
  await coupon.getByRole('button',{name:'Disable',exact:true}).click();
  await expect(coupon).toContainText('Unavailable');
});
