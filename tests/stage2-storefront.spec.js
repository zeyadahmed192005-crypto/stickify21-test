import { expect, test } from '@playwright/test';

test('recently viewed has a deep link, preserves history and supports clearing it',async({page})=>{
  await page.goto('/#/recently-viewed');
  await expect(page.getByRole('heading',{name:'Recently Viewed',level:1})).toBeVisible();
  await expect(page.locator('[data-recent-empty]')).toBeVisible();
  await page.goto('/#/product/stk-anm-15');
  await expect(page.locator('#product-detail-modal')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#recently-viewed-track article')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('#recently-viewed-track article')).toHaveCount(1);
  await page.locator('[data-recent-clear]').click();
  await expect(page.locator('[data-recent-empty]')).toBeVisible();
});

test('English storefront links eight collections to the catalog and keeps product selection explicit', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.locator('#categories-cards-grid a')).toHaveCount(8);
  await expect(page.locator('#featured-grid article')).toHaveCount(4);
  await expect(page.locator('#showcase-section')).toBeHidden();
  await page.locator('.hero-actions a').first().click();
  await expect(page.locator('#catalog-products-area')).toBeVisible();
  await expect(page.locator('#products-grid article')).toHaveCount(24);
  const card = page.locator('#products-grid article[data-product-id="stk-anm-15"]');
  const favorite = card.locator('[data-favorite]');
  await favorite.click();
  await expect(favorite).toHaveAttribute('aria-pressed','true');
  await page.reload();
  await expect(favorite).toHaveAttribute('aria-pressed','true');
  await card.locator('h3 a').click();
  const detail = page.locator('#product-detail-modal');
  await expect(detail).toBeVisible();
  const purchase = detail.getByRole('button',{name:'Add to Cart'});
  await expect(purchase).toBeDisabled();
  await detail.locator('[data-detail-size="large"]').click();
  await detail.locator('[data-detail-finish="glossy"]').click();
  await expect(purchase).toBeEnabled();
  const panel = page.locator('.store-detail-panel');
  await expect.poll(() => panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(card.locator('h3 a')).toBeFocused();
});

test('Mobile filter sheet excludes sticker variants on bookmarks and supports recovery from no results',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#/catalog?category=bookmarks');
  await expect(page.locator('#catalog-heading')).toHaveText('Bookmarks');
  const opener=page.locator('#show-catalog-filters');
  await opener.click();
  const sheet=page.locator('#catalog-filter-dialog');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('#catalog-sticker-filters')).toBeHidden();
  await sheet.locator('[name=max]').fill('1');
  await sheet.getByRole('button',{name:'Apply filters'}).click();
  await expect(opener).toBeFocused();
  await expect(page.locator('#catalog-empty-state')).toBeVisible();
  await page.locator('#catalog-empty-state button').click();
  await expect(page.locator('#products-grid article')).toHaveCount(24);
});

test('Product deep links show unavailable price and artwork states and preserve SVG artwork',async({page})=>{
  await page.goto('/#/product/stk-1');
  await expect(page.locator('#product-detail-modal')).toBeVisible();
  await expect.poll(()=>page.locator('.product-detail-art img').evaluate(image=>image.naturalWidth)).toBeGreaterThan(0);
  await page.evaluate(()=>{
    const key='stickify21_products';
    const products=JSON.parse(localStorage.getItem(key));
    const product=products.find(item=>item.id==='stk-1');
    Object.assign(product,{price:null,image:null,svg:null,inStock:false});
    localStorage.setItem(key,JSON.stringify(products));
  });
  await page.reload();
  await expect(page.locator('#product-detail-total-price')).toHaveText('Price unavailable');
  await expect(page.locator('.product-detail-art')).toContainText('Image unavailable');
  await expect(page.locator('#product-detail-modal').getByRole('button',{name:'Add to Cart'})).toBeDisabled();
});
