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

test('accepting all current prices updates singles and both bundle paths in one save',async({page})=>{
  await page.goto('/#/catalog');
  await expect(page.locator('#products-grid .sticker-card').first()).toBeVisible();
  const original=await page.evaluate(async()=>{
    const {SEED_PRODUCTS}=await import('/src/data/seed.js');
    const lines=[
      ['stk-anm-15','small','matte',5,25],
      ['stk-anm-01','medium','glossy',5,35],
      ['stk-anm-02','large','matte',2,50],
    ].map(([productId,sizeKey,finish,quantity,price],index)=>{
      const {sku,type,category,nameEn,nameAr}=SEED_PRODUCTS.find(product=>product.id===productId);
      return {id:'old-line-'+index,productId,sku,type,category,nameEn,nameAr,sizeKey,finish,quantity,price};
    });
    const parts=Array.from({length:5},()=>({...lines[0],id:lines[0].productId,quantity:1}));
    const studio={id:'old-studio-pack',type:'pack',studioBundle:true,nameEn:'Studio selection',packSize:5,quantity:1,
      price:100,rawTotal:125,savings:25,discountRate:.2,items:parts};
    const items=[...lines,studio];
    localStorage.setItem('stickify21_cart',JSON.stringify(items));
    return items;
  });
  await page.reload();
  await page.goto('/#/cart');
  const cart=page.locator('#cart-modal');
  const autoBundle=cart.locator('.buy-auto-pack');
  const subtotal=cart.locator('.buy-totals dd').first();
  await expect(autoBundle.locator(':scope > p > strong')).toHaveText('EGP 210');
  await expect(subtotal).toHaveText('EGP 410');

  const accept=cart.getByRole('button',{name:'Accept all current prices'});
  await accept.click();
  await expect(accept).toHaveCount(0);
  await expect(cart.getByRole('button',{name:'Accept current price',includeHidden:true})).toHaveCount(0);
  await expect(autoBundle.locator(':scope > p > strong')).toHaveText('EGP 157.5');
  await expect(subtotal).toHaveText('EGP 297.5');

  const expected=original.slice(0,3).map((line,index)=>({...line,price:[20,25,30][index]}));
  expected.push({...original[3],price:80,rawTotal:100,savings:20,items:original[3].items.map(part=>({...part,price:20}))});
  const savedCart=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('stickify21_cart')));
  expect(await savedCart()).toEqual(expected);
  await page.reload();
  await expect(subtotal).toHaveText('EGP 297.5');
  expect(await savedCart()).toEqual(expected);
  await cart.locator('#cart-destination').selectOption('cairo');
  await page.goto('/#/checkout');
  await expect(page.locator('#buy-checkout-summary .buy-totals dd').last()).toHaveText('EGP 297.5');
  await expect(page.locator('#checkout-submit-btn')).toBeEnabled();
});
