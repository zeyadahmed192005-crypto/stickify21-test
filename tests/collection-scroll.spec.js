import { test, expect } from '@playwright/test';

for (const [lang,width] of [['en',390],['ar',320],['en',1440]]) {
  test('collection artwork and horizontal navigation in '+lang+' at '+width,async({page})=>{
    await page.setViewportSize({width,height:850});
    await page.goto('/?lang='+lang+'#/');
    const rail=page.locator('#categories-cards-grid');
    const cards=rail.locator('.collection-tile');
    await expect(cards).toHaveCount(8);
    await expect(cards.locator('img')).toHaveCount(8);
    await rail.scrollIntoViewIfNeeded();
    const geometry=await rail.evaluate(el=>({
      overflow:el.scrollWidth>el.clientWidth,
      rows:new Set([...el.children].map(card=>card.offsetTop)).size,
      pageFits:document.documentElement.scrollWidth===document.documentElement.clientWidth,
    }));
    expect(geometry).toEqual({overflow:true,rows:1,pageFits:true});
    await expect(rail).toHaveAttribute('tabindex','0');
    const initial=await rail.evaluate(el=>el.scrollLeft);
    await cards.last().focus();
    await expect.poll(()=>rail.evaluate(el=>el.scrollLeft)).not.toBe(initial);
    for(const art of await cards.locator('img').all()){
      await art.scrollIntoViewIfNeeded();
      await expect.poll(()=>art.evaluate(img=>img.complete&&img.naturalWidth>0)).toBe(true);
    }
    await cards.last().click();
    await expect(page).toHaveURL(/#\/catalog\?category=brand/);
    await expect(page.locator('#products-grid .sticker-card').first()).toBeVisible();
  });
}

test('default collection artwork survives changed product image paths', async ({page}) => {
  await page.goto('/#/');
  await expect(page.locator('#categories-cards-grid img')).toHaveCount(8);
  await page.evaluate(() => {
    const key = 'stickify21_products';
    const products = JSON.parse(localStorage.getItem(key));
    if (!products?.length) throw new Error('Expected seeded catalog products');
    localStorage.setItem(key, JSON.stringify(products.map(product => ({
      ...product,
      image: './' + product.image,
    }))));
  });
  await page.reload();
  const images = page.locator('#categories-cards-grid img');
  await expect(images).toHaveCount(8);
  await expect.poll(() => images.evaluateAll(artwork =>
    artwork.every(image => image.complete && image.naturalWidth > 0)
  )).toBe(true);
});
