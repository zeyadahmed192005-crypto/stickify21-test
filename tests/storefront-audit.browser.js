import {test,expect} from '@playwright/test';

test('pre-rendered catalog, product and bilingual metadata work without scripting',async({browser})=>{
  const context=await browser.newContext({javaScriptEnabled:false});
  const page=await context.newPage();
  await page.goto('http://127.0.0.1:42831/');
  await expect(page.locator('html')).toHaveAttribute('lang','ar');
  await expect(page.locator('.collection-tile')).toHaveCount(8);
  await expect(page.locator('#featured-grid article')).toHaveCount(4);
  await page.goto('http://127.0.0.1:42831/en/catalog');
  await expect(page.locator('html')).toHaveAttribute('dir','ltr');
  expect(await page.locator('#products-grid article').count()).toBeGreaterThan(100);
  await page.goto('http://127.0.0.1:42831/ar/product/ANM-15');
  await expect(page.locator('#prerendered-route h1')).toBeVisible();
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href','https://stickify21.com/ar/product/ANM-15');
  await expect(page.locator('link[hreflang=en]')).toHaveAttribute('href','https://stickify21.com/en/product/ANM-15');
  for (const schema of await page.locator('script[type="application/ld+json"]').allTextContents()) JSON.parse(schema);
  await context.close();
});

test('legacy links, Arabic RTL, language picker and query-based bookmarks',async({page})=>{
  await page.goto('/?lang=ar#/catalog?category=bookmarks');
  await expect(page).toHaveURL(/\/ar\/catalog\?category=bookmarks$/);
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expect(page.locator('#products-grid article').first()).toBeVisible();
  await page.locator('#lang-toggle-btn').click();
  await expect(page).toHaveURL(/\/en\/catalog\?category=bookmarks$/);
  await expect(page.locator('#skip-store-navigation')).toHaveText(/skip/i);
  await expect(page.locator('a[href*="stickify21-admin"]')).toHaveCount(0);
  await page.goto('/en/#/product/stk-1');
  await expect(page).toHaveURL(/\/en\/product\/DEV-01$/);
  await expect(page.locator('#product-detail-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/en\/catalog$/);
});

test('route sweep and storage-denied visits do not crash',async({page})=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    for (const name of ['localStorage','sessionStorage']) {
      Object.defineProperty(window,name,{get(){throw new DOMException('Storage blocked','SecurityError');}});
    }
  });
  await page.goto('/en/catalog');
  await expect(page.locator('#products-grid article').first()).toBeVisible();
  await expect(page.getByText(/visit only/)).toBeVisible();
  for(const path of ['/bundle','/custom-print','/track','/contact','/gallery','/size-guide','/preview','/shipping','/faq','/about','/policies','/policies/returns']){
    await page.goto('/en'+path);
    await expect(page.locator('main h1:visible').first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('mobile navigation, skip link, counters and WhatsApp remain accessible',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/en/');
  await page.keyboard.press('Tab');
  await expect(page.locator('#skip-store-navigation')).toBeFocused();
  await expect(page.getByRole('button',{name:'Cart, 0 items'})).toBeVisible();
  await expect(page.locator('.header-links')).toBeHidden();
  await expect(page.locator('html')).toHaveCSS('--max-width','85rem');
  const whatsApp=await page.locator('.mobile-whatsapp').boundingBox();
  const nav=await page.locator('.mobile-destinations').boundingBox();
  expect(whatsApp.y+whatsApp.height).toBeLessThan(nav.y);
});


test('a clean product URL adds an item and opens checkout without saving an order',async({page})=>{
  let writes=0;
  page.on('request',request=>{if(request.method()==='POST') writes++;});
  await page.goto('/en/product/ANM-15');
  const product=page.locator('#product-detail-modal');
  await expect(product).toBeVisible();
  await product.locator('[data-detail-size=medium]').click();
  await product.locator('[data-detail-finish=matte]').click();
  await product.getByRole('button',{name:'Add to Cart',exact:true}).click();
  await expect(page).toHaveURL(/\/en\/cart$/);
  const cart=page.locator('[data-commerce-view=cart]');
  await expect(cart.locator('[data-buy-index]')).toHaveCount(1);
  await cart.locator('a[data-store-route="#/checkout"]').click();
  await expect(page).toHaveURL(/\/en\/checkout$/);
  await expect(page.locator('[data-commerce-view=checkout] h1')).toBeVisible();
  expect(writes).toBe(0);
});

test('the language switch works before the storefront module loads',async({page})=>{
  await page.route('**/app.js',route=>route.abort());
  await page.goto('/ar/#categories-section');
  await page.locator('#lang-toggle-btn').click();
  await expect(page).toHaveURL(/\/en\/#categories-section$/);
  await expect(page.locator('html')).toHaveAttribute('lang','en');
});

test('product artwork holds its space while images and fonts load',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.route('**/app.js',route=>route.abort());
  let release;
  const hold=new Promise(resolve=>{release=resolve;});
  const delay=async route=>{await hold;await route.continue();};
  await page.route(/\/assets\/optimized\/ANM-15-[a-f0-9]+-\d+\.(?:avif|webp)$/,delay);
  await page.route('**/*.woff2',delay);
  try{
    await page.goto('/ar/product/ANM-15',{waitUntil:'domcontentloaded'});
    const image=page.locator('#prerendered-route .product-page-fallback img');
    await expect(image).toBeVisible();
    expect(await image.evaluate(img=>img.naturalWidth)).toBe(0);
    const initial=await image.boundingBox();
    release();
    await expect.poll(()=>image.evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
    await page.evaluate(()=>document.fonts.ready);
    expect(await image.boundingBox()).toEqual(initial);
  }finally{release();}
});
