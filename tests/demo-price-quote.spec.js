import { test, expect } from '@playwright/test';

test('demo catalog uses the approved prices for every size and finish',async({page})=>{
  await page.goto('/#/product/stk-anm-15');
  const dialog=page.locator('#product-detail-modal');
  for (const [size,price] of [['small',20],['medium',25],['large',30]]) {
    await dialog.locator('[data-detail-size="'+size+'"]').click();
    for (const finish of ['matte','glossy']) {
      await dialog.locator('[data-detail-finish="'+finish+'"]').click();
      await expect(dialog.locator('#product-detail-total-price')).toContainText('EGP '+price);
    }
  }
  const bookmark=await page.evaluate(async()=>{
    const {SEED_PRODUCTS}=await import('/src/data/seed.js');
    return SEED_PRODUCTS.find(product=>product.type==='bookmark').id;
  });
  await page.goto('/#/product/'+bookmark);
  await expect(dialog.locator('#product-detail-total-price')).toContainText('EGP 10');
});

for (const language of ['en','ar']) {
  test('custom prints open a quote request on WhatsApp in '+language,async({page})=>{
    await page.goto('/?lang='+language+'#/custom-print');
    const section=page.locator('#custom-order');
    const link=section.getByRole('link',{name:language==='en'?'Request a Quote':'اطلب عرض سعر'});
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('target','_blank');
    const target=new URL(await link.getAttribute('href'));
    expect(target.origin).toBe('https://wa.me');
    expect(target.pathname).toBe('/201043546503');
    expect(target.searchParams.get('text')).toMatch(language==='en'?/Quantity:/u:/الكمية/u);
    await expect(section.locator('#studio-print-add')).toHaveCount(0);
  });
}
